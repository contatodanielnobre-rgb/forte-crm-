/* O que a equipe faz nas aprovações. Quem chama (a rota /api/aprovacoes) já conferiu a permissão. */
import "server-only";
import { z } from "zod";
import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, t } from "@/db";
import type { SessionUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createId } from "@/lib/id";
import { removeNotices, slidesOf } from "@/lib/approvals/core";
import { CAPTION_MAX, IMAGE_EXT, MAX_CAROUSELS, MAX_SLIDES, VIDEO_EXT, kindOfPath, slugify } from "@/lib/approvals/shared";
import { allowVideos, copyFromStudio, removeFiles, signedUrls, signUpload } from "@/lib/approvals/storage";
import { studioFiles } from "@/lib/approvals/studio";
import { resendApproval } from "@/lib/approvals/resend";
import { currentRevisions, setAutoMode, startRevisions } from "@/lib/approvals/agent";

export type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => {
  console.error("[aprovacoes]", e instanceof Error ? e.message : e);
  return { ok: false, error: e instanceof UserError ? e.message : fallback };
};
class UserError extends Error {}

const DAY = 86_400_000;
const UPLOAD_RE = /^envios\/[a-z0-9]{24}\.(png|jpg|webp|mp4|mov|webm)$/;
const Source = z.discriminatedUnion("from", [
  z.object({ from: z.literal("criador"), imageId: z.uuid() }),
  z.object({ from: z.literal("envio"), path: z.string().regex(UPLOAD_RE), width: z.number().int().positive().max(30000), height: z.number().int().positive().max(30000) }),
]);
const text = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const Input = z.object({
  clientId: z.string().max(40).nullable(),
  clientName: z.string().trim().min(2, "Informe o nome do cliente.").max(120),
  clientPhone: text(40),
  title: z.string().trim().min(2, "Dê um título ao envio.").max(140),
  message: text(2000),
  days: z.number().int().min(1).max(365),
  carousels: z.array(z.object({ title: text(140), caption: text(CAPTION_MAX), slides: z.array(Source).min(1) }))
    .min(1, "Escolha pelo menos um slide.").max(MAX_CAROUSELS, `No máximo ${MAX_CAROUSELS} carrosséis por link.`),
});
export type ApprovalInput = z.input<typeof Input>;
type SlideSource = z.infer<typeof Source>;

/** endereços para o navegador enviar as imagens direto ao armazenamento */
export async function requestUploads(types: unknown): Promise<Result<{ files: { path: string; url: string }[] }>> {
  const list = z.array(z.enum([...IMAGE_EXT, ...VIDEO_EXT])).min(1).max(MAX_SLIDES).safeParse(types);
  if (!list.success) return { ok: false, error: "Envie imagens PNG, JPG ou WEBP, ou vídeos MP4, MOV ou WEBM." };
  try {
    if (list.data.some((e) => (VIDEO_EXT as readonly string[]).includes(e))) await allowVideos();
    const files: { path: string; url: string }[] = [];
    for (let i = 0; i < list.data.length; i += 8) {
      files.push(...(await Promise.all(list.data.slice(i, i + 8).map(async (ext) => { const path = `envios/${createId(24)}.${ext}`; return { path, url: await signUpload(path) }; }))));
    }
    return { ok: true, files };
  } catch (e) { return fail(e, "Não consegui preparar o envio das imagens."); }
}

/** leva as imagens escolhidas para a gaveta das aprovações; devolve onde cada uma ficou */
async function placeFiles(approvalId: string, items: { id: string; source: SlideSource }[]) {
  const fromStudio = await studioFiles(items.flatMap((i) => (i.source.from === "criador" ? [i.source.imageId] : [])));
  const uploads = items.flatMap((i) => (i.source.from === "envio" ? [i.source.path] : []));
  const present = await signedUrls(uploads, 60);
  if (uploads.some((p) => !present.has(p))) throw new UserError("Um dos arquivos não chegou inteiro. Envie de novo.");
  const placed = new Map<string, { path: string; kind: "IMAGEM" | "VIDEO"; width: number | null; height: number | null; sourceImageId: string | null }>();
  const copied: string[] = [];
  try {
    for (let i = 0; i < items.length; i += 5) {
      // espera o grupo inteiro antes de reclamar, para não deixar cópia pela metade para trás
      const done = await Promise.allSettled(items.slice(i, i + 5).map(async ({ id, source }) => {
        if (source.from === "envio") { placed.set(id, { path: source.path, kind: kindOfPath(source.path), width: source.width, height: source.height, sourceImageId: null }); return; }
        const file = fromStudio.get(source.imageId);
        if (!file) throw new UserError("Um dos slides escolhidos não está mais no Criador. Atualize a página.");
        const ext = /\.(png|jpe?g|webp)$/i.exec(file.path)?.[1].toLowerCase() ?? "png";
        const path = `${approvalId}/${id}-${createId(6)}.${ext}`;
        await copyFromStudio(file.path, path);
        copied.push(path);
        placed.set(id, { path, kind: "IMAGEM", width: file.width, height: file.height, sourceImageId: source.imageId });
      }));
      const broken = done.find((d) => d.status === "rejected");
      if (broken) throw broken.reason;
    }
  } catch (e) { await removeFiles(copied); throw e; }
  return placed;
}

export async function createApproval(user: SessionUser, input: unknown): Promise<Result<{ id: string }>> {
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const d = p.data;
  const total = d.carousels.reduce((n, c) => n + c.slides.length, 0);
  if (total > MAX_SLIDES) return { ok: false, error: `No máximo ${MAX_SLIDES} slides por link.` };
  try {
    const id = createId();
    const rows = d.carousels.flatMap((c, ci) => c.slides.map((source, si) => ({ id: createId(), source, carousel: ci + 1, position: si + 1, title: c.title, caption: c.caption })));
    const placed = await placeFiles(id, rows);
    const client = d.clientId ? (await db.select({ id: t.clients.id }).from(t.clients).where(eq(t.clients.id, d.clientId)))[0] : undefined;
    try {
      await db.transaction(async (tx) => {
        await tx.insert(t.approvals).values({
          id, token: createId(28), slug: slugify(d.clientName, d.title), title: d.title, clientId: client?.id ?? null, clientName: d.clientName,
          clientPhone: d.clientPhone, message: d.message, createdBy: user.id, expiresAt: new Date(Date.now() + d.days * DAY),
        });
        await tx.insert(t.approvalSlides).values(rows.map((r) => ({ id: r.id, approvalId: id, carousel: r.carousel, carouselTitle: r.title, carouselCaption: r.caption, position: r.position, ...placed.get(r.id)! })));
      });
    } catch (e) { await removeFiles([...placed.values()].map((f) => f.path)); throw e; }
    await audit(user.id, "create", "approval", id, `Aprovação "${d.title}" criada para ${d.clientName} (${total} ${total === 1 ? "item" : "itens"})`);
    revalidatePath("/aprovacoes");
    return { ok: true, id };
  } catch (e) { return fail(e, "Não consegui gerar o link. Tente de novo."); }
}

async function load(id: string) {
  const [a] = await db.select().from(t.approvals).where(eq(t.approvals.id, String(id)));
  if (!a) throw new UserError("Esta aprovação não existe mais.");
  return a;
}
const refresh = (id: string) => { revalidatePath("/aprovacoes"); revalidatePath(`/aprovacoes/${id}`); };

/** troca a imagem de um slide (versão corrigida). O pedido do cliente fica guardado para ele conferir. */
export async function replaceSlide(user: SessionUser, approvalId: string, slideId: string, source: unknown): Promise<Result> {
  const s = Source.safeParse(source);
  if (!s.success) return { ok: false, error: "Imagem inválida." };
  try {
    const a = await load(approvalId);
    const [slide] = await db.select().from(t.approvalSlides).where(and(eq(t.approvalSlides.id, String(slideId)), eq(t.approvalSlides.approvalId, a.id)));
    if (!slide) throw new UserError("Não encontrei este slide.");
    const file = (await placeFiles(a.id, [{ id: slide.id, source: s.data }])).get(slide.id)!;
    await db.insert(t.approvalSlideVersions).values({ approvalId: a.id, slideId: slide.id, path: slide.path, kind: slide.kind, width: slide.width, height: slide.height, round: a.round, request: slide.comment ?? slide.previousComment, by: "EQUIPE" });
    await db.update(t.approvalSlides).set({ ...file, sourceImageId: file.sourceImageId ?? slide.sourceImageId, decision: "PENDENTE", previousComment: slide.comment ?? slide.previousComment, comment: null, decidedAt: null, changedRound: a.status === "AGUARDANDO" && a.round > 1 ? a.round : slide.changedRound }).where(eq(t.approvalSlides.id, slide.id));
    await db.update(t.approvalRevisions).set({ status: "DESCARTADA", lockedUntil: null }).where(and(eq(t.approvalRevisions.slideId, slide.id), ne(t.approvalRevisions.status, "ENVIADA")));
    // com o cliente revisando, a rodada muda para a página dele pedir a atualização
    if (a.status === "AGUARDANDO") await db.update(t.approvals).set({ round: a.round + 1 }).where(eq(t.approvals.id, a.id));
    await audit(user.id, "update", "approval", a.id, `Slide ${slide.carousel}.${slide.position} trocado em "${a.title}"`);
    refresh(a.id);
    return { ok: true };
  } catch (e) { return fail(e, "Não consegui trocar a imagem."); }
}

/** manda de volta para o cliente (reaprovação): aplica as artes que a IA deixou prontas e reabre o link */
export async function reopenApproval(user: SessionUser, id: string): Promise<Result> {
  try {
    const a = await load(id);
    // um link vencido ou encerrado volta a valer
    if (a.status === "ENCERRADO") await db.update(t.approvals).set({ status: "AJUSTES" }).where(eq(t.approvals.id, a.id));
    if (!(await resendApproval(a.id, user.id))) throw new UserError("Este link já está aberto para o cliente.");
    refresh(a.id);
    return { ok: true };
  } catch (e) { return fail(e, "Não consegui reabrir o link."); }
}

export async function closeApproval(user: SessionUser, id: string): Promise<Result> {
  try {
    const a = await load(id);
    await db.update(t.approvals).set({ status: "ENCERRADO" }).where(eq(t.approvals.id, a.id));
    await audit(user.id, "update", "approval", a.id, `Link de aprovação "${a.title}" encerrado`);
    refresh(a.id);
    return { ok: true };
  } catch (e) { return fail(e, "Não consegui encerrar o link."); }
}

export async function deleteApproval(user: SessionUser, id: string): Promise<Result> {
  try {
    const a = await load(id);
    const slides = await slidesOf(a.id);
    const old = await db.select({ path: t.approvalSlideVersions.path }).from(t.approvalSlideVersions).where(eq(t.approvalSlideVersions.approvalId, a.id));
    const made = await db.select({ id: t.approvalRevisions.id, attempts: t.approvalRevisions.attempts }).from(t.approvalRevisions).where(eq(t.approvalRevisions.approvalId, a.id));
    // inclui as tentativas que a conferência recusou (a IA grava ia-<ajuste>-<tentativa>.png)
    const tries = made.flatMap((r) => Array.from({ length: r.attempts + 1 }, (_, i) => `${a.id}/ia-${r.id}-${i + 1}.png`));
    await db.delete(t.approvals).where(eq(t.approvals.id, a.id));
    await removeNotices(a.id);
    await removeFiles([...new Set([...slides.map((s) => s.path), ...old.map((v) => v.path), ...tries])]);
    await audit(user.id, "delete", "approval", a.id, `Aprovação "${a.title}" excluída`);
    revalidatePath("/aprovacoes");
    return { ok: true };
  } catch (e) { return fail(e, "Não consegui excluir."); }
}

/** liga ou desliga o reenvio automático */
export async function toggleAuto(user: SessionUser, on: boolean): Promise<Result> {
  await setAutoMode(on);
  await audit(user.id, "update", "settings", "approvals_auto", `Reenvio automático das aprovações ${on ? "ligado" : "desligado"}`);
  revalidatePath("/aprovacoes");
  return { ok: true };
}

/** começa a IA numa aprovação com ajustes que ainda não passou por ela (ou depois de uma falha) */
export async function runAgent(_user: SessionUser, id: string, base: string): Promise<Result<{ started: number }>> {
  try {
    const a = await load(id);
    if (a.status !== "AJUSTES") throw new UserError("Só dá para ajustar depois que o cliente finalizar pedindo mudanças.");
    return { ok: true, started: await startRevisions(a.id, base) };
  } catch (e) { return fail(e, "Não consegui chamar a IA."); }
}

/** refazer, descartar ou aceitar um ajuste da IA */
export async function reviseSlide(_user: SessionUser, id: string, revisionId: string, what: "refazer" | "descartar" | "aceitar", base: string, extra?: string): Promise<Result> {
  try {
    const a = await load(id);
    const r = (await currentRevisions(a)).find((x) => x.id === revisionId);
    if (!r || a.status !== "AJUSTES") throw new UserError("Este ajuste não está mais aberto. Atualize a tela.");
    if (what === "refazer") await startRevisions(a.id, base, { slideId: r.slideId, extra: (extra ?? "").trim().slice(0, 1500) || r.extra });
    else if (what === "descartar") await db.update(t.approvalRevisions).set({ status: "DESCARTADA", lockedUntil: null }).where(eq(t.approvalRevisions.id, r.id));
    else {
      if (!r.resultPath) throw new UserError("Não há arte para aceitar.");
      await db.update(t.approvalRevisions).set({ status: "PRONTA", error: null }).where(eq(t.approvalRevisions.id, r.id));
    }
    refresh(a.id);
    return { ok: true };
  } catch (e) { return fail(e, "Não consegui fazer isso agora."); }
}

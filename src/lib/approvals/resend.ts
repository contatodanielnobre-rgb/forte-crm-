/* Reaprovação: aplica as artes novas (guardando as antigas), devolve o link ao cliente e atualiza o carrossel no Criador. */
import "server-only";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { db, t } from "@/db";
import { audit } from "@/lib/audit";
import { copyToStudio } from "./storage";
import { UUID_RE } from "./studio";

const DAY = 86_400_000;

/**
 * `userId` vazio = reabertura automática (só vale para aprovação com ajustes pedidos).
 * O que foi aprovado continua aprovado; o resto volta para o cliente, marcado como alterado nesta rodada.
 * Devolve false se alguém já tinha reaberto (nada é aplicado duas vezes).
 */
export async function resendApproval(approvalId: string, userId: string | null) {
  const done: { slideId: string; sourceImageId: string; path: string; request: string; width: number | null; height: number | null }[] = [];
  const result = await db.transaction(async (tx) => {
    const [a] = await tx.select().from(t.approvals).where(eq(t.approvals.id, approvalId)).for("update");
    if (!a || (!userId && a.status !== "AJUSTES") || (a.status === "AGUARDANDO" && a.expiresAt.getTime() > Date.now())) return null;
    const round = a.round + 1;
    const slides = await tx.select().from(t.approvalSlides).where(eq(t.approvalSlides.approvalId, a.id));
    const revs = await tx.select().from(t.approvalRevisions).where(and(eq(t.approvalRevisions.approvalId, a.id), eq(t.approvalRevisions.round, a.round), ne(t.approvalRevisions.status, "DESCARTADA"))).orderBy(desc(t.approvalRevisions.createdAt));
    for (const s of slides) {
      if (s.decision !== "AJUSTE") continue;
      const r = revs.find((x) => x.slideId === s.id);
      if (r?.status === "PRONTA" && r.resultPath) {
        await tx.insert(t.approvalSlideVersions).values({ approvalId: a.id, slideId: s.id, path: s.path, kind: s.kind, width: s.width, height: s.height, round: a.round, request: s.comment, by: "IA" });
        await tx.update(t.approvalSlides).set({ path: r.resultPath, width: r.resultWidth ?? s.width, height: r.resultHeight ?? s.height, decision: "PENDENTE", previousComment: s.comment, comment: null, decidedAt: null }).where(eq(t.approvalSlides.id, s.id));
        await tx.update(t.approvalRevisions).set({ status: "ENVIADA", updatedAt: new Date() }).where(eq(t.approvalRevisions.id, r.id));
        if (s.sourceImageId) done.push({ slideId: s.id, sourceImageId: s.sourceImageId, path: r.resultPath, request: s.comment ?? r.request, width: r.resultWidth, height: r.resultHeight });
      } else {
        await tx.update(t.approvalSlides).set({ decision: "PENDENTE", previousComment: s.comment, comment: null, decidedAt: null }).where(eq(t.approvalSlides.id, s.id));
      }
    }
    // o que sobrou rodando perde a validade: a rodada mudou
    await tx.update(t.approvalRevisions).set({ status: "DESCARTADA", lockedUntil: null }).where(and(eq(t.approvalRevisions.approvalId, a.id), sql`${t.approvalRevisions.status} in ('FILA','ANALISANDO','GERANDO','CONFERINDO')`));
    // o cliente volta no que ele pediu para mudar e no que foi trocado nesta rodada (um link só reativado não muda)
    const swapped = await tx.select({ id: t.approvalSlideVersions.slideId }).from(t.approvalSlideVersions).where(and(eq(t.approvalSlideVersions.approvalId, a.id), eq(t.approvalSlideVersions.round, a.round)));
    const again = [...new Set([...slides.filter((s) => s.decision === "AJUSTE").map((s) => s.id), ...swapped.map((v) => v.id)])];
    if (again.length) await tx.update(t.approvalSlides).set({ changedRound: round }).where(and(eq(t.approvalSlides.approvalId, a.id), inArray(t.approvalSlides.id, again), eq(t.approvalSlides.decision, "PENDENTE")));
    const pending = await tx.select({ id: t.approvalSlides.id }).from(t.approvalSlides).where(and(eq(t.approvalSlides.approvalId, a.id), eq(t.approvalSlides.decision, "PENDENTE")));
    // sem nada pendente (estava tudo aprovado ou o link só estava encerrado), reabre para rever tudo
    if (!pending.length) await tx.update(t.approvalSlides).set({ decision: "PENDENTE", decidedAt: null }).where(eq(t.approvalSlides.approvalId, a.id));
    await tx.update(t.approvals).set({ status: "AGUARDANDO", round, respondedAt: null, viewedAt: null, expiresAt: new Date(Math.max(a.expiresAt.getTime(), Date.now() + 30 * DAY)) }).where(eq(t.approvals.id, a.id));
    return a;
  });
  if (!result) return false;
  // o carrossel no Criador passa a ter a arte nova como versão atual (a anterior continua lá)
  for (const d of done) await studioVersion(d).catch((e) => console.error("[aprovacoes] versão no Criador", e instanceof Error ? e.message : e));
  await audit(userId, "update", "approval", result.id, `Reaprovação de "${result.title}" aberta para o cliente${userId ? "" : " (automática)"}`);
  return true;
}

async function studioVersion(d: { slideId: string; sourceImageId: string; path: string; request: string; width: number | null; height: number | null }) {
  if (!UUID_RE.test(d.sourceImageId)) return;
  const rows = (await db.execute(sql`
    select i.id::text as id, i.generation_id::text as gen, i.brand_id::text as brand, i.slide_index,
      (select max(v.version) from studio_images v where v.generation_id = i.generation_id and v.slide_index = i.slide_index) as top
    from studio_images i join studio_brands b on b.id = i.brand_id and b.owner_id is null where i.id = ${d.sourceImageId}::uuid`)) as unknown as { id: string; gen: string; brand: string; slide_index: number; top: number }[];
  const old = rows[0];
  if (!old) return;
  const id = randomUUID(), path = `${old.brand}/${old.gen}/${id}.png`;
  await copyToStudio(d.path, path);
  await db.transaction(async (tx) => {
    await tx.execute(sql`update studio_images set is_current = false where generation_id = ${old.gen}::uuid and slide_index = ${old.slide_index}`);
    await tx.execute(sql`
      insert into studio_images (id, generation_id, brand_id, slide_index, role, slide_text, slide_notes, prompt, ref_asset_ids, version, parent_id, is_current, status, storage_path, width, height, edit_note)
      select ${id}::uuid, generation_id, brand_id, slide_index, role, slide_text, slide_notes, prompt, ref_asset_ids, ${old.top + 1}, id, true, 'done', ${path}, ${d.width}, ${d.height}, ${`Ajuste pedido pelo cliente: ${d.request}`.slice(0, 600)}
      from studio_images where id = ${old.id}::uuid`);
    await tx.update(t.approvalSlides).set({ sourceImageId: id }).where(eq(t.approvalSlides.id, d.slideId));
  });
}

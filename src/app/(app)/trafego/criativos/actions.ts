"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, t } from "@/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { CREATIVE_STAGES } from "@/db/schema";
import { emitFlow } from "@/lib/os/hooks";

const int = z.coerce.number().int().min(0).catch(0);
const dec = z.coerce.number().min(0).catch(0);
const opt = z.string().trim().max(300).optional().transform((v) => (v ? v : null));
const schema = z.object({
  name: z.string().trim().min(2, "Informe o nome do criativo").max(200),
  clientId: opt, platform: z.string().trim().max(40).default("Meta"), campaign: opt, adSet: opt, objective: opt,
  format: z.string().trim().max(40).default("Vídeo"), publishedAt: opt,
  spend: dec, impressions: int, clicks: int, leads: int, conversions: int, revenue: dec,
  stage: z.enum(CREATIVE_STAGES).default("EM_TESTE"), testResult: opt, notes: z.string().trim().max(2000).optional().transform((v) => (v ? v : null)),
});
const parse = (fd: FormData) => {
  const p = schema.safeParse(Object.fromEntries(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  return { ...p.data, spend: p.data.spend.toFixed(2), revenue: p.data.revenue.toFixed(2) };
};
const reval = () => { revalidatePath("/trafego/criativos"); revalidatePath("/forte-os"); revalidatePath("/escritorio"); };

export async function createCreative(fd: FormData) {
  const user = await requirePermission("ads.view");
  const d = parse(fd);
  const [c] = await db.insert(t.adCreatives).values({ ...d, createdById: user.id }).returning();
  await audit(user.id, "create", "ad_creative", c.id, `Criativo ${c.name} registrado (${c.stage})`);
  reval();
}

export async function updateCreative(id: string, fd: FormData) {
  const user = await requirePermission("ads.view");
  const [cur] = await db.select().from(t.adCreatives).where(eq(t.adCreatives.id, id));
  if (!cur) throw new Error("Criativo não encontrado.");
  const d = parse(fd);
  await db.update(t.adCreatives).set({ ...d, updatedAt: new Date() }).where(eq(t.adCreatives.id, id));
  await audit(user.id, "update", "ad_creative", id, `Criativo ${d.name} atualizado`);
  if (cur.stage !== d.stage) await emitFlow({ type: "criativo.etapa", creativeId: id, from: cur.stage, to: d.stage }, { userId: user.id });
  reval();
}

/** Pedro (Tráfego) → Aninha (Social Media): cria o criativo em rascunho e a tarefa dela com prazo. */
export async function requestCreative(fd: FormData) {
  const user = await requirePermission("ads.view");
  const brief = String(fd.get("brief") ?? "").trim();
  if (brief.length < 5) throw new Error("Descreva o criativo que precisa (formato, oferta, gancho).");
  const clientId = String(fd.get("clientId") ?? "") || null;
  const due = String(fd.get("dueAt") ?? "");
  const format = String(fd.get("format") ?? "Vídeo");
  const [c] = await db.insert(t.adCreatives).values({ name: brief.slice(0, 120), clientId, format, stage: "EM_TESTE", notes: `Pedido à Social Media: ${brief}`, createdById: user.id }).returning();
  await emitFlow({ type: "criativo.solicitado", clientId, brief, creativeId: c.id, dueAt: due ? new Date(`${due}T18:00:00-03:00`) : null }, { userId: user.id });
  await audit(user.id, "create", "ad_creative", c.id, `Pedido de criativo à Social Media: ${brief.slice(0, 80)}`);
  reval();
}

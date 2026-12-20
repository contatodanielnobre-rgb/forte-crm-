/* Cliente Social Mídia: o que o cliente faz pelo link e os avisos para a equipe. Quem tem o link vê e responde. */
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, t } from "@/db";
import { signedUrls } from "@/lib/approvals/storage";
import { asKind, COMMENT_MAX, isFilled, isVideoPath, itemName, TOKEN_RE, type Media, type PublicCampaign, type Stage } from "./shared";

export type Campaign = typeof t.socialCampaigns.$inferSelect;
export type Item = typeof t.socialItems.$inferSelect;

export class SocialError extends Error { constructor(message: string, public status = 400) { super(message); } }

export async function itemsOf(campaignId: string) {
  const rows = await db.select().from(t.socialItems).where(eq(t.socialItems.campaignId, campaignId));
  return rows.sort((a, b) => (a.stage === b.stage ? a.week - b.week : a.stage === "ROTEIRO" ? -1 : 1));
}

export async function findByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [c] = await db.select().from(t.socialCampaigns).where(eq(t.socialCampaigns.token, token));
  return c ?? null;
}

/** endereços temporários (6 h) das artes; se o armazenamento falhar, a página abre sem as imagens */
async function mediaUrls(items: Item[]) {
  const paths = items.flatMap((i) => ((i.media ?? []) as Media[]).map((m) => m.path));
  try { return await signedUrls(paths, 6 * 3600); } catch (e) { console.error("[social] assinar artes", e instanceof Error ? e.message : e); return new Map<string, string>(); }
}

export async function publicView(c: Campaign, items: Item[]): Promise<PublicCampaign> {
  const [r] = c.responsibleId ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, c.responsibleId)) : [];
  const filled = items.filter(isFilled), urls = await mediaUrls(filled);
  return {
    clientName: c.clientName, name: c.name, responsible: r?.name ?? null, notice: c.notice ?? null,
    sentAt: { script: c.scriptSentAt?.toISOString() ?? null, delivery: c.deliverySentAt?.toISOString() ?? null },
    reviewer: c.reviewerName && c.reviewedAt ? { name: c.reviewerName, contact: c.reviewerContact ?? "", at: c.reviewedAt.toISOString() } : null,
    items: filled.map((i) => ({
      id: i.id, stage: i.stage as Stage, week: i.week, kind: asKind(i.kind), title: i.title ?? null, content: i.content, caption: i.caption ?? null, driveUrl: i.driveUrl,
      media: ((i.media ?? []) as Media[]).flatMap((m) => { const url = urls.get(m.path); return url ? [{ url, video: isVideoPath(m.path), width: m.width, height: m.height }] : []; }),
      decision: i.decision as PublicCampaign["items"][number]["decision"], comment: i.comment,
    })),
  };
}

export async function markViewed(c: Campaign) {
  if (!c.viewedAt) await db.update(t.socialCampaigns).set({ viewedAt: new Date() }).where(eq(t.socialCampaigns.id, c.id));
}

/* ───────────── avisos no sininho do CRM ───────────── */
type Kind = "info" | "warning" | "success" | "danger";
async function team(c: Campaign) {
  const managers = await db.select({ id: t.users.id }).from(t.users).where(and(inArray(t.users.role, ["ADMIN", "GESTOR"]), eq(t.users.active, true)));
  return [...new Set([...managers.map((m) => m.id), ...(c.responsibleId ? [c.responsibleId] : []), ...(c.createdBy ? [c.createdBy] : [])])];
}
/** o mesmo assunto volta ao topo como não lido, sem empilhar avisos repetidos */
async function notice(c: Campaign, key: string, title: string, body: string, kind: Kind) {
  const ids = await team(c);
  if (!ids.length) return;
  await db.insert(t.notifications)
    .values(ids.map((userId) => ({ id: `soc-${c.id}-${key}-${userId}`, userId, title: title.slice(0, 140), body: body.slice(0, 600), href: `/social-midia/${c.id}`, kind })))
    .onConflictDoUpdate({ target: t.notifications.id, set: { title: sql`excluded.title`, body: sql`excluded.body`, kind: sql`excluded.kind`, readAt: null, createdAt: sql`now()` } });
}

const stageName = (s: Stage) => (s === "ROTEIRO" ? "roteiro" : "material");

/** o cliente aprova ou pede alteração em uma semana */
export async function decide(c: Campaign, itemId: string, decision: "APROVADO" | "AJUSTE", comment: string) {
  const text = comment.trim().slice(0, COMMENT_MAX);
  if (decision === "AJUSTE" && text.length < 3) throw new SocialError("Conte o que você quer que a gente altere.");
  const [item] = await db.update(t.socialItems)
    .set({ decision, comment: decision === "AJUSTE" ? text : null, decidedAt: new Date() })
    .where(and(eq(t.socialItems.id, itemId), eq(t.socialItems.campaignId, c.id)))
    .returning();
  if (!item || !isFilled(item)) throw new SocialError("Não encontrei esta semana.", 404);
  const stage = item.stage as Stage, what = `${stageName(stage)} da semana ${item.week}`;
  if (decision === "AJUSTE") {
    await notice(c, `${stage}-${item.week}`, `✏️ ${c.clientName} pediu alteração no ${what}`, `“${text}” — ${c.name}`, "warning");
  } else {
    await notice(c, `${stage}-${item.week}`, `👍 ${c.clientName} aprovou o ${what}`, c.name, "info");
  }
  const all = (await itemsOf(c.id)).filter((i) => i.stage === stage && isFilled(i));
  if (all.length && all.every((i) => i.decision === "APROVADO")) {
    await notice(c, `${stage}-tudo`, `✅ ${c.clientName} aprovou ${stage === "ROTEIRO" ? "todos os roteiros" : "todo o material"}`, `${c.name}: ${all.length} ${all.length === 1 ? "semana aprovada" : "semanas aprovadas"}.${stage === "ROTEIRO" ? " Pode seguir para a produção." : " Pode programar as postagens."}`, "success");
  }
}

/** o cliente registra a avaliação da etapa inteira de uma vez (padrão da página da RotaXpress):
    cada item aprovado ou com ajuste, quem avaliou e observações gerais; a equipe recebe um aviso só */
export async function decideStage(c: Campaign, stage: Stage, answers: { itemId: string; decision: "APROVADO" | "AJUSTE"; comment: string }[], reviewer: { name: string; contact: string }, general: string) {
  const name = reviewer.name.trim().slice(0, 120), contact = reviewer.contact.trim().slice(0, 120);
  if (name.length < 2 || contact.length < 5) throw new SocialError("Preencha seu nome e o e-mail ou telefone.");
  const items = (await itemsOf(c.id)).filter((i) => i.stage === stage && isFilled(i));
  if (!items.length) throw new SocialError("Nada para avaliar nesta etapa.", 404);
  const byId = new Map(answers.map((a) => [String(a.itemId), a]));
  for (const i of items) {
    const a = byId.get(i.id);
    if (!a || (a.decision !== "APROVADO" && a.decision !== "AJUSTE")) throw new SocialError("Marque cada conteúdo como Aprovado ou Ajustar.");
    if (a.decision === "AJUSTE" && String(a.comment ?? "").trim().length < 3) throw new SocialError(`Descreva a alteração de "${itemName(i)}".`);
  }
  const now = new Date();
  const note = general.trim().slice(0, COMMENT_MAX);
  await db.transaction(async (tx) => {
    for (const i of items) {
      const a = byId.get(i.id)!;
      const text = a.decision === "AJUSTE" ? String(a.comment).trim().slice(0, COMMENT_MAX) : null;
      if (i.decision === a.decision && (i.comment ?? null) === text) continue;
      await tx.update(t.socialItems).set({ decision: a.decision, comment: text, decidedAt: now }).where(eq(t.socialItems.id, i.id));
    }
    await tx.update(t.socialCampaigns).set({ reviewerName: name, reviewerContact: contact, reviewedAt: now }).where(eq(t.socialCampaigns.id, c.id));
  });
  const adj = items.filter((i) => byId.get(i.id)!.decision === "AJUSTE");
  const what = stage === "ROTEIRO" ? "roteiros" : "material";
  if (adj.length) {
    const lines = adj.map((i) => `${itemName(i)}: “${String(byId.get(i.id)!.comment).trim()}”`).join(" · ");
    await notice(c, `${stage}-avaliacao`, `✏️ ${c.clientName} pediu ${adj.length} ${adj.length > 1 ? "ajustes" : "ajuste"} no ${what}`, `${name}: ${lines}${note ? ` · Obs.: ${note}` : ""} — ${c.name}`, "warning");
  } else {
    await notice(c, `${stage}-tudo`, `✅ ${c.clientName} aprovou ${stage === "ROTEIRO" ? "todos os roteiros" : "todo o material"}`, `${name} aprovou ${items.length} ${items.length === 1 ? "item" : "itens"} de ${c.name}.${note ? ` Obs.: ${note}` : ""}${stage === "ROTEIRO" ? " Pode seguir para a produção." : " Pode programar as postagens."}`, "success");
  }
}

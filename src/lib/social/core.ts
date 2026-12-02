/* Cliente Social Mídia: o que o cliente faz pelo link e os avisos para a equipe. Quem tem o link vê e responde. */
import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, t } from "@/db";
import { COMMENT_MAX, isFilled, TOKEN_RE, type PublicCampaign, type Stage } from "./shared";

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

export async function publicView(c: Campaign, items: Item[]): Promise<PublicCampaign> {
  const [r] = c.responsibleId ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, c.responsibleId)) : [];
  return {
    clientName: c.clientName, name: c.name, responsible: r?.name ?? null,
    items: items.filter(isFilled).map((i) => ({ id: i.id, stage: i.stage as Stage, week: i.week, content: i.content, driveUrl: i.driveUrl, decision: i.decision as PublicCampaign["items"][number]["decision"], comment: i.comment })),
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

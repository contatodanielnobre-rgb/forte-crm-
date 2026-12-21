/* Cliente Social Mídia: as campanhas com o resumo de cada uma (situação, tipos de conteúdo, capas),
   para a tela de clientes em cartões e para a tela de um cliente. */
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, t } from "@/db";
import { signedUrls } from "@/lib/approvals/storage";
import { periodRange, type ApprovalFilters } from "@/lib/approvals/list";
import { asKind, clientKey, isFilled, isVideoPath, KINDS, socialPath, stageState, stageSummary, type Kind, type Media, type StageState } from "./shared";

export type Overall = "AGUARDANDO" | "AJUSTES" | "APROVADO" | "RASCUNHO";
export const OVERALL_LABEL: Record<Overall, string> = { AGUARDANDO: "Aguardando o cliente", AJUSTES: "Pediu ajustes", APROVADO: "Aprovado", RASCUNHO: "Em preparo" };
export const OVERALL_TONE: Record<Overall, "amber" | "brand" | "green" | "blue"> = { AGUARDANDO: "amber", AJUSTES: "brand", APROVADO: "green", RASCUNHO: "blue" };

export interface Cover { path: string; video: boolean; ratio: number }

const overallOf = (script: StageState, delivery: StageState): Overall =>
  [script, delivery].includes("AJUSTES") ? "AJUSTES"
    : [script, delivery].includes("AGUARDANDO") ? "AGUARDANDO"
      : script !== "RASCUNHO" && delivery !== "RASCUNHO" && [script, delivery].some((s) => s === "APROVADO") && [script, delivery].every((s) => s === "APROVADO" || s === "VAZIO") ? "APROVADO"
        : "RASCUNHO";

/** todas as campanhas (filtradas por material e data), mais recentes primeiro */
export async function socialCampaigns(f: ApprovalFilters = {}) {
  const [campaigns, items, users] = await Promise.all([
    db.select().from(t.socialCampaigns).orderBy(desc(t.socialCampaigns.createdAt)),
    db.select().from(t.socialItems),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users),
  ]);
  const { from, to } = periodRange(f);
  const fromD = from ? new Date(`${from}T00:00:00-03:00`) : null, toD = to ? new Date(`${to}T23:59:59.999-03:00`) : null;
  const rows = campaigns.map((c) => {
    const mine = items.filter((i) => i.campaignId === c.id).sort((a, b) => (a.stage === b.stage ? a.week - b.week : a.stage === "ROTEIRO" ? -1 : 1));
    const filled = mine.filter(isFilled);
    const script = stageState(mine, "ROTEIRO", c.scriptSentAt), delivery = stageState(mine, "ENTREGA", c.deliverySentAt);
    const r = stageSummary(mine, "ROTEIRO"), e = stageSummary(mine, "ENTREGA");
    const kinds = Object.fromEntries(KINDS.map((k) => [k, filled.filter((i) => i.stage === "ENTREGA" && asKind(i.kind) === k).length])) as Record<Kind, number>;
    const covers: Cover[] = filled.filter((i) => i.stage === "ENTREGA").flatMap((i) => ((i.media ?? []) as Media[]).slice(0, 1).map((m) => ({ path: m.path, video: isVideoPath(m.path), ratio: m.width / m.height })));
    const last = [c.reviewedAt, c.deliverySentAt, c.scriptSentAt, c.createdAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0]!;
    const linkStage = e.total ? "ENTREGA" : "ROTEIRO";
    return {
      c, key: clientKey(c), items: mine, script, delivery, overall: overallOf(script, delivery),
      total: r.total + e.total, ok: r.ok + e.ok, change: r.change + e.change, kinds, covers, last,
      link: socialPath(c.token, linkStage), responsible: users.find((u) => u.id === c.responsibleId)?.name ?? null,
    };
  });
  return rows.filter((x) =>
    (!f.tipo || x.kinds[asKind(f.tipo.toUpperCase())] > 0)
    && (!fromD || x.c.createdAt >= fromD) && (!toD || x.c.createdAt <= toD));
}
export type CampaignRow = Awaited<ReturnType<typeof socialCampaigns>>[number];

/** um cartão por cliente: junta as campanhas dele */
export function byClient(rows: CampaignRow[]) {
  const map = new Map<string, CampaignRow[]>();
  for (const r of rows) map.set(r.key, [...(map.get(r.key) ?? []), r]);
  return [...map.entries()].map(([key, list]) => {
    const states = list.map((r) => r.overall);
    const overall: Overall = states.includes("AJUSTES") ? "AJUSTES" : states.includes("AGUARDANDO") ? "AGUARDANDO" : states.every((s) => s === "APROVADO") ? "APROVADO" : "RASCUNHO";
    const sum = (k: "total" | "ok" | "change") => list.reduce((n, r) => n + r[k], 0);
    const kinds = Object.fromEntries(KINDS.map((k) => [k, list.reduce((n, r) => n + r.kinds[k], 0)])) as Record<Kind, number>;
    // o link do cartão: a campanha que pede atenção (aguardando), senão a mais recente
    const focus = list.find((r) => r.overall === "AGUARDANDO") ?? list.find((r) => r.overall === "AJUSTES") ?? list[0];
    return {
      key, name: list[0].c.clientName, campaigns: list, overall, total: sum("total"), ok: sum("ok"), change: sum("change"), kinds,
      covers: list.flatMap((r) => r.covers).slice(0, 3), last: list.map((r) => r.last).sort((a, b) => b.getTime() - a.getTime())[0], link: focus.link,
    };
  });
}

/** endereços temporários das capas */
export async function coverUrls(covers: Cover[]) {
  return signedUrls(covers.map((c) => c.path), 3600).catch(() => new Map<string, string>());
}

/** clientes para o filtro (os mesmos valores da chave do cartão) */
export function clientOptions(rows: CampaignRow[]) {
  const out = new Map<string, string>();
  for (const r of rows) out.set(r.key, r.c.clientName);
  return [...out.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

/** clientes ativos do cadastro: cada um ganha o seu cartão, mesmo antes da primeira campanha */
export async function activeClients() {
  const rows = await db.select({ id: t.clients.id, name: t.clients.name, company: t.clients.company, since: t.clients.closedAt })
    .from(t.clients).where(and(eq(t.clients.status, "ATIVO"), eq(t.clients.isDemo, false))).orderBy(asc(t.clients.name));
  return rows.map((c) => ({ id: c.id, key: clientKey({ clientId: c.id, clientName: "" }), name: c.company || c.name, since: c.since }));
}
export type ActiveClient = Awaited<ReturnType<typeof activeClients>>[number];

/** opções do filtro: os clientes ativos e também quem já tem campanha (mesmo que não esteja mais ativo) */
export function filterOptions(active: ActiveClient[], rows: CampaignRow[]) {
  const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR");
  const out = new Map<string, string>();
  for (const r of rows) out.set(r.key, r.c.clientName);
  const names = new Set([...out.values()].map(norm));
  for (const c of active) if (!out.has(c.key) && !names.has(norm(c.name))) out.set(c.key, c.name);
  return [...out.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

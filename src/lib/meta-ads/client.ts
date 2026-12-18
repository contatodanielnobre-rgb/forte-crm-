/* Tráfego Pago: leitura ao vivo da Marketing API da Meta (somente leitura, nada é alterado nas contas).
   Token: META_ADS_ACCESS_TOKEN — token de Usuário do Sistema da BM da agência com a permissão ads_read
   e acesso às contas dos clientes. Ele fica só no servidor e nunca vai para o navegador. */
import "server-only";
import { unstable_cache } from "next/cache";
import { buildInsights, EMPTY, pickResultKind, actionValue, ranges, type ActionRow, type CampaignRow, type Metrics, type ResultKind } from "./insights";

const VERSION = process.env.META_ADS_API_VERSION || process.env.WHATSAPP_API_VERSION || "v25.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const APP_TZ = process.env.APP_TZ || "America/Fortaleza";

export const metaAdsConfigured = () => !!process.env.META_ADS_ACCESS_TOKEN;

export class MetaAdsError extends Error {}

type Paged<T> = { data?: T[]; paging?: { next?: string }; error?: { message?: string; code?: number } };

async function graph<T>(path: string, params: Record<string, string> = {}, maxPages = 10): Promise<T[]> {
  const token = process.env.META_ADS_ACCESS_TOKEN;
  if (!token) throw new MetaAdsError("META_ADS_ACCESS_TOKEN não configurado.");
  const u = new URL(`${GRAPH}/${path}`);
  u.search = new URLSearchParams({ ...params, access_token: token }).toString();
  let next: string | undefined = u.toString();
  const out: T[] = [];
  for (let i = 0; next && i < maxPages; i++) {
    const r: Response = await fetch(next, { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as Paged<T>;
    if (!r.ok || j.error) {
      const msg = j.error?.message || `HTTP ${r.status}`;
      // não expõe o token se a Meta ecoar a URL na mensagem
      throw new MetaAdsError(`A Meta recusou a consulta: ${msg.replaceAll(token, "***")}`);
    }
    out.push(...(j.data ?? []));
    next = j.paging?.next;
  }
  return out;
}

export interface AdAccount { id: string; name: string; currency: string; status: number; business: string | null }

export async function listAdAccounts(): Promise<AdAccount[]> {
  type Row = { account_id: string; name: string; currency: string; account_status: number; business?: { name?: string } };
  let rows: Row[];
  try {
    rows = await graph<Row>("me/adaccounts", { fields: "account_id,name,currency,account_status,business{name}", limit: "100" });
  } catch (e) {
    // o nome do BM exige a permissão business_management; sem ela, lista as contas sem esse detalhe
    if (!(e instanceof MetaAdsError) || !/business_management/.test(e.message)) throw e;
    rows = await graph<Row>("me/adaccounts", { fields: "account_id,name,currency,account_status", limit: "100" });
  }
  return rows.map((a) => ({ id: a.account_id, name: a.name, currency: a.currency, status: a.account_status, business: a.business?.name ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

type InsightRow = {
  campaign_id?: string; campaign_name?: string; objective?: string; date_start?: string;
  spend?: string; impressions?: string; reach?: string; frequency?: string; inline_link_clicks?: string; actions?: ActionRow[];
};
const FIELDS = "campaign_id,campaign_name,objective,spend,impressions,reach,frequency,inline_link_clicks,actions";

const toMetrics = (r: InsightRow | undefined, kind: ResultKind): Metrics => r ? {
  spend: Number(r.spend) || 0, impressions: Number(r.impressions) || 0, reach: Number(r.reach) || 0,
  clicks: Number(r.inline_link_clicks) || 0, frequency: Number(r.frequency) || 0,
  results: kind === "click" ? Number(r.inline_link_clicks) || 0 : actionValue(r.actions, kind) ?? 0,
} : { ...EMPTY };

const insights = (account: string, range: { since: string; until: string }, extra: Record<string, string> = {}) =>
  graph<InsightRow>(`act_${account}/insights`, { level: "campaign", fields: FIELDS, time_range: JSON.stringify(range), limit: "500", ...extra });

export interface AccountReport {
  account: AdAccount | null;
  range: ReturnType<typeof ranges>;
  total: { current: Metrics; previous: Metrics };
  campaigns: CampaignRow[];
  daily: { label: string; spend: number; results: number }[];
  mainKind: ResultKind | null;
  insights: ReturnType<typeof buildInsights>;
  fetchedAt: string;
}

export async function accountReport(accountId: string, days: number): Promise<AccountReport> {
  const id = accountId.replace(/^act_/, "");
  if (!/^\d+$/.test(id)) throw new MetaAdsError("Conta de anúncios inválida.");
  const range = ranges(days, new Date(), APP_TZ);
  const [cur, prev, daily, totals, campaigns, accounts] = await Promise.all([
    insights(id, range.current),
    insights(id, range.previous),
    insights(id, range.current, { time_increment: "1" }),
    Promise.all([range.current, range.previous].map((r) =>
      graph<InsightRow>(`act_${id}/insights`, { level: "account", fields: "spend,impressions,reach,frequency,inline_link_clicks", time_range: JSON.stringify(r) }))),
    graph<{ id: string; name: string; effective_status: string; objective?: string; daily_budget?: string; lifetime_budget?: string }>(`act_${id}/campaigns`, { fields: "id,name,effective_status,objective,daily_budget,lifetime_budget", limit: "200" }),
    listAdAccounts().catch(() => [] as AdAccount[]),
  ]);

  // linhas por campanha: as que gastaram em algum dos períodos + as ativas (para pegar "ativa sem entrega")
  const ids = new Set([...cur, ...prev].map((r) => r.campaign_id!).filter(Boolean));
  campaigns.filter((c) => c.effective_status === "ACTIVE").forEach((c) => ids.add(c.id));
  const rows: CampaignRow[] = [...ids].map((cid) => {
    const c = cur.find((r) => r.campaign_id === cid), pv = prev.find((r) => r.campaign_id === cid), meta = campaigns.find((x) => x.id === cid);
    const objective = meta?.objective ?? c?.objective ?? pv?.objective ?? null;
    const kind = pickResultKind(objective, c?.actions, pv?.actions);
    // orçamento vem em centavos da moeda da conta; campanhas com orçamento nos conjuntos (ABO) não têm orçamento próprio
    const dailyBudget = meta?.daily_budget ? Number(meta.daily_budget) / 100 : null;
    return { id: cid, name: meta?.name ?? c?.campaign_name ?? pv?.campaign_name ?? cid, status: meta?.effective_status ?? "—", objective, kind, dailyBudget, current: toMetrics(c, kind), previous: toMetrics(pv, kind) };
  }).sort((a, b) => b.current.spend - a.current.spend || b.previous.spend - a.previous.spend);

  // resultado principal da conta = o tipo com mais investimento no período
  const byKind = new Map<ResultKind, number>();
  rows.forEach((r) => byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + r.current.spend));
  const mainKind = [...byKind.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const sumResults = (pick: (r: CampaignRow) => Metrics) => rows.filter((r) => r.kind === mainKind).reduce((s, r) => s + pick(r).results, 0);

  const acct = (r: InsightRow | undefined, results: number): Metrics => ({ ...toMetrics(r, "click"), results });
  const total = { current: acct(totals[0][0], sumResults((r) => r.current)), previous: acct(totals[1][0], sumResults((r) => r.previous)) };

  // série diária (todos os dias do período, mesmo sem gasto)
  const kindOf = new Map(rows.map((r) => [r.id, r.kind]));
  const series = new Map<string, { spend: number; results: number }>();
  for (let d = new Date(`${range.current.since}T12:00:00Z`); d <= new Date(`${range.current.until}T12:00:00Z`); d = new Date(d.getTime() + 86_400_000)) series.set(d.toISOString().slice(0, 10), { spend: 0, results: 0 });
  for (const r of daily) {
    const s = series.get(r.date_start ?? ""); if (!s) continue;
    const kind = kindOf.get(r.campaign_id ?? "") ?? "click";
    s.spend += Number(r.spend) || 0;
    if (kind === mainKind) s.results += toMetrics(r, kind).results;
  }

  return {
    account: accounts.find((a) => a.id === id) ?? null,
    range, total, campaigns: rows, mainKind,
    daily: [...series.entries()].map(([day, v]) => ({ label: `${day.slice(8, 10)}/${day.slice(5, 7)}`, spend: Math.round(v.spend * 100) / 100, results: v.results })),
    insights: buildInsights(rows),
    fetchedAt: new Date().toISOString(),
  };
}

export interface AdsWeekRow { id: string; name: string; status: number; spend: number; clicks: number; impressions: number; leads: number; messages: number }

/** Resumo dos últimos 7 dias de cada conta (Escritório virtual). Uma consulta por conta, em paralelo: uma conta com
 *  problema (pagamento pendente, sem acesso) não derruba as outras. Guardado por 15 min no servidor. */
export const adsWeekSummary = unstable_cache(async (): Promise<AdsWeekRow[]> => {
  type Row = { spend?: string; inline_link_clicks?: string; impressions?: string; actions?: ActionRow[] };
  const accounts = await listAdAccounts();
  const res = await Promise.allSettled(accounts.map((a) => graph<Row>(`act_${a.id}/insights`, { level: "account", date_preset: "last_7d", fields: "spend,inline_link_clicks,impressions,actions" }, 1)));
  const failed = res.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  if (failed.length) console.warn(`[meta-ads] resumo semanal: ${failed.length} conta(s) sem dados —`, String(failed[0].reason?.message ?? failed[0].reason).slice(0, 200));
  if (accounts.length && failed.length === accounts.length) throw failed[0].reason;
  return accounts.map((a, k) => {
    const r = res[k], i = r.status === "fulfilled" ? r.value[0] : undefined;
    return {
      id: a.id, name: a.name, status: a.status,
      spend: Number(i?.spend) || 0, clicks: Number(i?.inline_link_clicks) || 0, impressions: Number(i?.impressions) || 0,
      leads: actionValue(i?.actions, "lead") ?? 0, messages: actionValue(i?.actions, "message") ?? 0,
    };
  }).sort((x, y) => y.spend - x.spend);
}, ["meta-ads-week-summary-v2"], { revalidate: 900 });

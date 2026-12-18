/* Tráfego Pago (Meta Ads): regras puras de cálculo, sem acesso à rede nem ao banco (testáveis).
   - Escolhe o "resultado" de cada campanha a partir do objetivo e das ações que a Meta devolve.
   - Compara o período atual com o anterior e gera os insights (alertas e boas notícias). */

export type ActionRow = { action_type: string; value: string };

export type ResultKind = "purchase" | "lead" | "message" | "landing" | "click";
export const RESULT_LABEL: Record<ResultKind, { one: string; many: string; cost: string }> = {
  purchase: { one: "compra", many: "compras", cost: "Custo por compra" },
  lead: { one: "cadastro", many: "cadastros", cost: "Custo por cadastro" },
  message: { one: "conversa no WhatsApp", many: "conversas no WhatsApp", cost: "Custo por conversa" },
  landing: { one: "visita à página", many: "visitas à página", cost: "Custo por visita" },
  click: { one: "clique no link", many: "cliques no link", cost: "Custo por clique" },
};

/** Tipos de ação por resultado. Dentro de cada grupo os tipos se sobrepõem (ex.: lead e lead_grouped):
 *  usa-se só o primeiro presente, nunca a soma. */
const ACTION_TYPES: Record<ResultKind, string[]> = {
  purchase: ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase", "onsite_conversion.purchase"],
  lead: ["onsite_conversion.lead_grouped", "lead", "offsite_conversion.fb_pixel_lead", "onsite_web_lead"],
  message: ["onsite_conversion.messaging_conversation_started_7d"],
  landing: ["omni_landing_page_view", "landing_page_view"],
  click: ["link_click"],
};

const PREFERENCE: Record<string, ResultKind[]> = {
  OUTCOME_LEADS: ["lead", "message"], LEAD_GENERATION: ["lead", "message"],
  OUTCOME_ENGAGEMENT: ["message", "lead"], MESSAGES: ["message"],
  OUTCOME_SALES: ["purchase", "message", "lead"], CONVERSIONS: ["purchase", "lead", "message"],
  OUTCOME_TRAFFIC: ["landing", "click"], LINK_CLICKS: ["click", "landing"],
};
const FALLBACK: ResultKind[] = ["purchase", "lead", "message", "landing", "click"];

export function actionValue(actions: ActionRow[] | undefined, kind: ResultKind): number | null {
  for (const type of ACTION_TYPES[kind]) {
    const a = actions?.find((x) => x.action_type === type);
    if (a) return Number(a.value) || 0;
  }
  return null;
}

/** Qual resultado a campanha persegue: o preferido do objetivo que tiver dados; senão o primeiro presente; senão cliques. */
export function pickResultKind(objective: string | null | undefined, ...actionSets: (ActionRow[] | undefined)[]): ResultKind {
  const pref = PREFERENCE[objective ?? ""] ?? [];
  const has = (k: ResultKind) => actionSets.some((s) => actionValue(s, k) !== null);
  return pref.find(has) ?? FALLBACK.find(has) ?? pref[0] ?? "click";
}

export interface Metrics { spend: number; impressions: number; reach: number; clicks: number; results: number; frequency: number }
export const EMPTY: Metrics = { spend: 0, impressions: 0, reach: 0, clicks: 0, results: 0, frequency: 0 };

export const ctr = (m: Metrics) => (m.impressions ? (m.clicks / m.impressions) * 100 : 0);
export const cpm = (m: Metrics) => (m.impressions ? (m.spend / m.impressions) * 1000 : 0);
export const cpc = (m: Metrics) => (m.clicks ? m.spend / m.clicks : 0);
export const cpr = (m: Metrics) => (m.results ? m.spend / m.results : null);

/** variação % (null quando não há base para comparar) */
export function delta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || !previous) return null;
  return ((current - previous) / previous) * 100;
}

export interface CampaignRow {
  id: string; name: string; status: string; objective: string | null; kind: ResultKind;
  /** orçamento diário da campanha (CBO), em reais; null quando o orçamento está nos conjuntos */
  dailyBudget?: number | null;
  current: Metrics; previous: Metrics;
}

export type InsightTone = "red" | "amber" | "green" | "blue";
export interface Insight { tone: InsightTone; title: string; detail: string; campaign?: string }

const money = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const p = (v: number) => `${Math.abs(v).toFixed(0)}%`;

/** Regras dos insights. Ordem de saída: problemas primeiro, depois atenção, depois boas notícias. */
export function buildInsights(rows: CampaignRow[]): Insight[] {
  const out: Insight[] = [];
  for (const r of rows) {
    const c = r.current, label = RESULT_LABEL[r.kind];
    const active = r.status === "ACTIVE";
    if (active && c.spend === 0) {
      out.push({ tone: "red", campaign: r.name, title: "Campanha ativa sem entrega", detail: "Está ligada, mas não gastou nada no período. Confira orçamento, pagamento, público e se os anúncios foram aprovados." });
      continue;
    }
    if (c.spend >= 50 && c.results === 0 && r.kind !== "click") {
      out.push({ tone: "red", campaign: r.name, title: `Gastou ${money(c.spend)} sem nenhum(a) ${label.one}`, detail: "Revise a oferta, o criativo e o caminho até a conversão (página ou WhatsApp)." });
    }
    const now = cpr(c), before = cpr(r.previous), d = delta(now, before);
    if (d !== null && r.previous.results >= 3) {
      if (d >= 25) out.push({ tone: "amber", campaign: r.name, title: `${label.cost} subiu ${p(d)}`, detail: `Foi de ${money(before!)} para ${money(now!)}. Veja se algum anúncio cansou ou se o público saturou.` });
      else if (d <= -20) out.push({ tone: "green", campaign: r.name, title: `${label.cost} caiu ${p(d)}`, detail: `Foi de ${money(before!)} para ${money(now!)}. Bom momento para testar mais verba nessa campanha.` });
    }
    if (c.frequency >= 3) out.push({ tone: "amber", campaign: r.name, title: `Frequência alta (${c.frequency.toFixed(1).replace(".", ",")})`, detail: "As mesmas pessoas estão vendo o anúncio muitas vezes. Troque os criativos ou amplie o público." });
    if (c.impressions >= 1000 && ctr(c) < 0.8) out.push({ tone: "amber", campaign: r.name, title: `CTR baixo (${ctr(c).toFixed(2).replace(".", ",")}%)`, detail: "Poucas pessoas clicam. Teste um novo gancho nos primeiros segundos ou outra imagem." });
  }
  const rank: Record<InsightTone, number> = { red: 0, amber: 1, blue: 2, green: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Datas (AAAA-MM-DD) no fuso informado: os N dias completos até ontem e os N dias anteriores. */
export function ranges(days: number, now = new Date(), tz = "America/Fortaleza") {
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const today = new Date(`${fmt(now)}T12:00:00Z`);
  const shift = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString().slice(0, 10);
  return {
    current: { since: shift(days), until: shift(1) },
    previous: { since: shift(days * 2), until: shift(days + 1) },
  };
}

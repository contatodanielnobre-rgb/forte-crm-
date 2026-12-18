/* Tráfego Pago + CRM: atribuição de leads a campanhas e funil comercial.
   Regras puras (testáveis) — sem rede nem banco. A leitura do banco fica em attribution-db.ts. */

export type AdPlatform = "meta" | "google" | "tiktok" | "linkedin";

export interface Attribution {
  utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; utmContent: string | null; utmTerm: string | null;
  platform: AdPlatform | null; campaignId: string | null; adsetId: string | null; adId: string | null; clickId: string | null;
}

const val = (flat: Record<string, string>, ...keys: string[]) => {
  for (const k of keys) { const v = flat[k]?.trim(); if (v) return v.slice(0, 200); }
  return null;
};
const digits = (v: string | null) => (v && /^\d{4,30}$/.test(v) ? v : null);

/** Lê UTMs, IDs de clique e IDs do Meta Lead Ads (Make/Zapier/n8n) dos campos recebidos. `flat` tem as chaves em minúsculas. */
export function parseAttribution(flat: Record<string, string>): Attribution | null {
  const utmSource = val(flat, "utm_source"), utmMedium = val(flat, "utm_medium");
  const utmCampaign = val(flat, "utm_campaign", "campanha", "campaign", "campaign_name");
  const utmContent = val(flat, "utm_content", "ad_name"), utmTerm = val(flat, "utm_term", "adset_name");
  const fbclid = val(flat, "fbclid"), gclid = val(flat, "gclid", "gbraid", "wbraid"), ttclid = val(flat, "ttclid"), li = val(flat, "li_fat_id");
  const campaignId = digits(val(flat, "campaign_id", "utm_id", "campanha_id"));
  const adsetId = digits(val(flat, "adset_id", "ad_group_id", "adgroup_id"));
  const adId = digits(val(flat, "ad_id", "anuncio_id"));

  const src = `${utmSource ?? ""} ${flat.source ?? flat.origem ?? ""}`.toLowerCase();
  const platform: AdPlatform | null =
    gclid || /google|adwords/.test(src) ? "google"
    : ttclid || /tiktok/.test(src) ? "tiktok"
    : li || /linkedin/.test(src) ? "linkedin"
    : fbclid || flat.leadgen_id || flat.form_id || /facebook|instagram|\bfb\b|\big\b|meta/.test(src) || adId || campaignId ? "meta"
    : null;

  const a: Attribution = { utmSource, utmMedium, utmCampaign, utmContent, utmTerm, platform, campaignId, adsetId, adId, clickId: fbclid ?? gclid ?? ttclid ?? li };
  return Object.values(a).some(Boolean) ? a : null;
}

/** Linha de lead atribuído, como vem do banco. */
export interface AttributedLead {
  campaignId: string | null; utmCampaign: string | null; platform: string | null;
  enteredAt: Date; firstContactAt: Date | null; wonAt: Date | null; lostAt: Date | null;
  advanced: boolean; value: number;
}

export interface Funnel {
  received: number; attended: number; unattended: number; advanced: number; won: number; lost: number;
  revenue: number; avgFirstContactMin: number | null; conversion: number;
}

export function funnel(rows: AttributedLead[]): Funnel {
  const attended = rows.filter((r) => r.firstContactAt), won = rows.filter((r) => r.wonAt);
  const mins = attended.map((r) => (r.firstContactAt!.getTime() - r.enteredAt.getTime()) / 60000).filter((m) => m >= 0);
  return {
    received: rows.length, attended: attended.length, unattended: rows.length - attended.length,
    advanced: rows.filter((r) => r.advanced || r.wonAt).length, won: won.length, lost: rows.filter((r) => r.lostAt).length,
    revenue: won.reduce((s, r) => s + r.value, 0),
    avgFirstContactMin: mins.length ? mins.reduce((s, m) => s + m, 0) / mins.length : null,
    conversion: rows.length ? (won.length / rows.length) * 100 : 0,
  };
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Liga cada lead a uma campanha da plataforma: pelo ID da campanha; se não houver, pelo nome (utm_campaign = nome da campanha). */
export function matchCampaign(lead: Pick<AttributedLead, "campaignId" | "utmCampaign">, campaigns: { id: string; name: string }[]): string | null {
  if (lead.campaignId && campaigns.some((c) => c.id === lead.campaignId)) return lead.campaignId;
  if (lead.utmCampaign) {
    const u = norm(lead.utmCampaign);
    if (/^\d+$/.test(lead.utmCampaign) && campaigns.some((c) => c.id === lead.utmCampaign)) return lead.utmCampaign;
    const hit = campaigns.find((c) => norm(c.name) === u);
    if (hit) return hit.id;
  }
  return null;
}

export interface CampaignSales { leads: number; won: number; revenue: number }

/** Leads, vendas e faturamento do CRM por campanha (só os leads que casam com alguma campanha da lista). */
export function salesByCampaign(rows: AttributedLead[], campaigns: { id: string; name: string }[]): Map<string, CampaignSales> {
  const out = new Map<string, CampaignSales>();
  for (const r of rows) {
    const id = matchCampaign(r, campaigns);
    if (!id) continue;
    const s = out.get(id) ?? { leads: 0, won: 0, revenue: 0 };
    s.leads++;
    if (r.wonAt) { s.won++; s.revenue += r.value; }
    out.set(id, s);
  }
  return out;
}

export const roas = (revenue: number, spend: number) => (spend > 0 && revenue > 0 ? revenue / spend : null);
export const roi = (revenue: number, spend: number) => (spend > 0 && revenue > 0 ? (revenue - spend) / spend : null);

export interface CrmInsight { tone: "red" | "amber" | "green" | "blue"; title: string; detail: string; campaign?: string }

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Alertas que só existem cruzando anúncio com venda: leads que não viram venda e campanhas que merecem escala. */
export function crmInsights(campaigns: { id: string; name: string; spend: number }[], sales: Map<string, CampaignSales>): CrmInsight[] {
  const out: CrmInsight[] = [];
  for (const c of campaigns) {
    const s = sales.get(c.id);
    if (!s) continue;
    if (s.leads >= 10 && s.won === 0) out.push({ tone: "amber", campaign: c.name, title: `${s.leads} leads no CRM e nenhuma venda`, detail: "A campanha gera contatos, mas eles não fecham. Revise a qualificação do público, a oferta e a velocidade do atendimento antes de aumentar a verba." });
    const r = roas(s.revenue, c.spend);
    if (r !== null && r >= 3 && c.spend >= 100) out.push({ tone: "green", campaign: c.name, title: `Oportunidade de escala: ROAS ${r.toFixed(1).replace(".", ",")}x`, detail: `${s.won} venda(s) e ${brl(s.revenue)} de faturamento para ${brl(c.spend)} investidos. Teste aumentar o orçamento aos poucos (20% a cada 2–3 dias).` });
  }
  return out;
}

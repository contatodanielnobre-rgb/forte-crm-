/* Leitura e gravação da atribuição de leads (colunas criadas por migrations-extra/0500_leads_atribuicao.sql).
   Usa SQL direto e tolera a coluna ainda não existir (deploy de preview usa o banco de produção sem migrar):
   nesse caso a página mostra o funil como "aguardando" em vez de quebrar. */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { AttributedLead, Attribution } from "./attribution";

const APP_TZ = process.env.APP_TZ || "America/Fortaleza";

export async function saveAttribution(leadId: string, a: Attribution | null): Promise<void> {
  if (!a) return;
  try {
    await db.execute(sql`update leads set
      utm_source = coalesce(utm_source, ${a.utmSource}), utm_medium = coalesce(utm_medium, ${a.utmMedium}),
      utm_campaign = coalesce(utm_campaign, ${a.utmCampaign}), utm_content = coalesce(utm_content, ${a.utmContent}),
      utm_term = coalesce(utm_term, ${a.utmTerm}), ad_platform = coalesce(ad_platform, ${a.platform}),
      ad_campaign_id = coalesce(ad_campaign_id, ${a.campaignId}), ad_adset_id = coalesce(ad_adset_id, ${a.adsetId}),
      ad_id = coalesce(ad_id, ${a.adId}), click_id = coalesce(click_id, ${a.clickId})
      where id = ${leadId}`);
  } catch (e) {
    // a entrada do lead nunca falha por causa da atribuição
    console.warn("[atribuição] não gravada:", (e as Error).message);
  }
}

type Row = {
  campaign_id: string | null; utm_campaign: string | null; platform: string | null;
  entered_at: string | Date; first_contact_at: string | Date | null; won_at: string | Date | null; lost_at: string | Date | null;
  advanced: boolean; value: string | number | null;
};

/** Leads vindos de anúncio que entraram no período (datas AAAA-MM-DD no fuso do app). null = colunas ainda não criadas. */
export async function attributedLeads(range: { since: string; until: string }): Promise<AttributedLead[] | null> {
  try {
    const rows = (await db.execute(sql`
      select l.ad_campaign_id as campaign_id, l.utm_campaign, l.ad_platform as platform,
        l.entered_at, l.won_at, l.lost_at,
        (s.is_default = false and s.is_lost = false) as advanced,
        coalesce(nullif(l.value, 0), c.contract_value, 0) as value,
        (select min(i.created_at) from interactions i where i.lead_id = l.id and i.type <> 'sistema') as first_contact_at
      from leads l
      join pipeline_stages s on s.id = l.stage_id
      left join clients c on c.lead_id = l.id
      where l.is_demo = false
        and (l.ad_platform is not null or l.ad_campaign_id is not null or l.utm_campaign is not null or l.click_id is not null)
        and l.entered_at >= (${range.since}::date)::timestamp at time zone ${APP_TZ}
        and l.entered_at < ((${range.until}::date + 1)::timestamp at time zone ${APP_TZ})
    `)) as unknown as Row[];
    const d = (v: string | Date | null) => (v ? new Date(v) : null);
    return rows.map((r) => ({
      campaignId: r.campaign_id, utmCampaign: r.utm_campaign, platform: r.platform,
      enteredAt: new Date(r.entered_at), firstContactAt: d(r.first_contact_at), wonAt: d(r.won_at), lostAt: d(r.lost_at),
      advanced: !!r.advanced, value: Number(r.value) || 0,
    }));
  } catch (e) {
    if (/utm_campaign|ad_platform|ad_campaign_id|click_id/.test((e as Error).message)) return null;
    throw e;
  }
}

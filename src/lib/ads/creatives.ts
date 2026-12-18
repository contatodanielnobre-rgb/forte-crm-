/** Métricas dos criativos por cálculo comum (sem IA). Sem base para a divisão → null ("sem registro"). */
import type { CreativeStage } from "@/db/schema";

export const STAGE_LABEL: Record<CreativeStage, string> = {
  EM_TESTE: "Em teste", APROVADO: "Aprovado", PRE_ESCALA: "Pré-escala", EM_ESCALA: "Em escala", PAUSADO: "Pausado", REPROVADO: "Reprovado",
};
export const STAGE_TONE: Record<CreativeStage, "amber" | "green" | "blue" | "purple" | "gray" | "red"> = {
  EM_TESTE: "amber", APROVADO: "green", PRE_ESCALA: "blue", EM_ESCALA: "purple", PAUSADO: "gray", REPROVADO: "red",
};
export const FORMATS = ["Vídeo", "Reels", "Imagem", "Carrossel", "Stories", "Outro"] as const;

type M = { spend: number | string; impressions: number; clicks: number; leads: number; conversions: number; revenue: number | string };
const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function creativeMetrics(c: M) {
  const spend = Number(c.spend) || 0, revenue = Number(c.revenue) || 0;
  return {
    spend, revenue,
    ctr: div(c.clicks * 100, c.impressions),
    cpc: div(spend, c.clicks),
    cpm: div(spend * 1000, c.impressions),
    cpl: div(spend, c.leads),
    cpa: div(spend, c.conversions),
    roas: div(revenue, spend),
  };
}

export function totals(list: M[]) {
  const sum = list.reduce<{ spend: number; impressions: number; clicks: number; leads: number; conversions: number; revenue: number }>((a, c) => ({ spend: a.spend + (Number(c.spend) || 0), impressions: a.impressions + c.impressions, clicks: a.clicks + c.clicks, leads: a.leads + c.leads, conversions: a.conversions + c.conversions, revenue: a.revenue + (Number(c.revenue) || 0) }),
    { spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, revenue: 0 });
  return { ...sum, ...creativeMetrics(sum) };
}

import { db, t } from "@/db";
import { eq } from "drizzle-orm";

/** Regras do programa de afiliados (settings.key = "affiliates"). */
export type AffiliateSettings = {
  maxPercent: number; // % total que o afiliado divide entre a própria comissão e o desconto do indicado
  defaultCommission: number; // sugestão inicial de comissão ao criar o 1º link
  releaseDays: number; // dias de carência entre o pagamento do cliente e a comissão ficar disponível
  minWithdrawal: number; // saque mínimo (R$)
  selfSignup: boolean; // permite cadastro pelo próprio afiliado (fica PENDENTE até aprovação)
};
export const DEFAULT_AFFILIATE_SETTINGS: AffiliateSettings = { maxPercent: 10, defaultCommission: 10, releaseDays: 30, minWithdrawal: 50, selfSignup: true };

export async function getAffiliateSettings(): Promise<AffiliateSettings> {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "affiliates"));
  return { ...DEFAULT_AFFILIATE_SETTINGS, ...((row?.value as Partial<AffiliateSettings>) ?? {}) };
}
export async function saveAffiliateSettings(v: AffiliateSettings) {
  await db.insert(t.settings).values({ key: "affiliates", value: v as never }).onConflictDoUpdate({ target: t.settings.key, set: { value: v as never } });
}

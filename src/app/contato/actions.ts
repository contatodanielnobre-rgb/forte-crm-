"use server";
import { intakeLead, normalizeIntake } from "@/lib/services/lead-intake";

export type ContactState = { error?: string; values?: Record<string, string>; done?: boolean } | undefined;

/** Formulário público /contato (link da bio, anúncios, site): cria o lead direto no Pipeline. */
export async function submitContact(meta: { source: string | null; campaign: string | null; tracking?: Record<string, string> }, _: ContactState, fd: FormData): Promise<ContactState> {
  const values = Object.fromEntries(fd.entries()) as Record<string, string>;
  if (values.website) return { done: true }; // campo-isca contra robôs
  try {
    // UTMs/IDs de clique vêm da URL da página (não do formulário); limitados a chaves e tamanhos conhecidos
    const tracking = Object.fromEntries(Object.entries(meta.tracking ?? {}).filter(([k, v]) => /^(utm_[a-z]+|fbclid|gclid|gbraid|wbraid|ttclid|li_fat_id|campaign_id|adset_id|ad_id)$/.test(k) && typeof v === "string").slice(0, 16).map(([k, v]) => [k, v.slice(0, 200)]));
    const input = normalizeIntake({ ...values, ...tracking, origem: meta.source ?? "Site", campanha: meta.campaign ?? undefined });
    await intakeLead({ ...input, extra: {} });
    return { done: true };
  } catch (e) { return { error: (e as Error).message, values }; }
}

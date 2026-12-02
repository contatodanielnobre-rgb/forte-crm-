"use server";
import { intakeLead, normalizeIntake } from "@/lib/services/lead-intake";

export type ContactState = { error?: string; values?: Record<string, string>; done?: boolean } | undefined;

/** Formulário público /contato (link da bio, anúncios, site): cria o lead direto no Pipeline. */
export async function submitContact(meta: { source: string | null; campaign: string | null }, _: ContactState, fd: FormData): Promise<ContactState> {
  const values = Object.fromEntries(fd.entries()) as Record<string, string>;
  if (values.website) return { done: true }; // campo-isca contra robôs
  try {
    const input = normalizeIntake({ ...values, origem: meta.source ?? "Site", campanha: meta.campaign ?? undefined });
    await intakeLead({ ...input, extra: {} });
    return { done: true };
  } catch (e) { return { error: (e as Error).message, values }; }
}

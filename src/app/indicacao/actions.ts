"use server";
import { z } from "zod";
import { optStr, optEmail } from "@/lib/zod";
import { createReferralFromLink } from "@/lib/affiliates/core";

export type ReferralState = { error?: string; values?: Record<string, string>; done?: { affiliateName: string; discount: number } } | undefined;

export async function submitReferral(code: string, _: ReferralState, fd: FormData): Promise<ReferralState> {
  if (fd.get("website")) return { done: { affiliateName: "", discount: 0 } }; // campo-isca contra robôs
  const p = z.object({ name: z.string().trim().min(2, "Informe seu nome"), company: optStr, phone: z.string().trim().min(10, "Informe seu WhatsApp com DDD"), email: optEmail, message: optStr })
    .safeParse(Object.fromEntries(fd.entries()));
  const values = Object.fromEntries(fd.entries()) as Record<string, string>;
  if (!p.success) return { error: p.error.issues[0].message, values };
  try {
    const r = await createReferralFromLink(code, { name: p.data.name, company: p.data.company, phone: p.data.phone, email: p.data.email, message: p.data.message ? p.data.message.slice(0, 1000) : null });
    return { done: { affiliateName: r.affiliateName, discount: r.discount } };
  } catch (e) { return { error: (e as Error).message, values }; }
}

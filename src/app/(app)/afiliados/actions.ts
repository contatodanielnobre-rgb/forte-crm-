"use server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, t } from "@/db";
import { run } from "@/lib/affiliates/result";
import { requirePermission, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { assertStrongPassword, passwordError } from "@/lib/password";
import { saveFile } from "@/lib/storage";
import { optStr } from "@/lib/zod";
import { num } from "@/lib/format";
import { getAffiliateSettings, saveAffiliateSettings } from "@/lib/affiliates/settings";
import { syncCommissions } from "@/lib/affiliates/core";

const obj = (fd: FormData) => Object.fromEntries(fd.entries()) as Record<string, string>;
const optPct = z.string().optional().nullable().transform((v) => (v === undefined || v === null || v === "" ? null : Number(String(v).replace(",", "."))))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 100), "Percentual inválido (0 a 100).");
const reval = (id?: string) => { revalidatePath("/afiliados"); if (id) revalidatePath(`/afiliados/${id}`); };

export async function createAffiliate(fd: FormData) { return run(() => _createAffiliate(fd)); }
async function _createAffiliate(fd: FormData) {
  const user = await requirePermission("affiliates.view");
  const p = z.object({ name: z.string().trim().min(2, "Informe o nome"), email: z.email("E-mail inválido"), phone: optStr, document: optStr, password: z.string().refine((v) => !passwordError(v), passwordError("") ?? ""), maxPercent: optPct, notes: optStr }).safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  const email = p.data.email.toLowerCase().trim();
  const [exists] = await db.select({ id: t.affiliates.id }).from(t.affiliates).where(eq(t.affiliates.email, email));
  if (exists) throw new Error("Já existe um afiliado com este e-mail.");
  const [a] = await db.insert(t.affiliates).values({ name: p.data.name, email, phone: p.data.phone, document: p.data.document, notes: p.data.notes, passwordHash: await hashPassword(p.data.password), maxPercent: p.data.maxPercent === null ? null : p.data.maxPercent.toFixed(2), status: "ATIVO" }).returning();
  await audit(user.id, "create", "affiliate", a.id, `Afiliado ${a.name} cadastrado`);
  reval();
}

export async function updateAffiliate(id: string, fd: FormData) { return run(() => _updateAffiliate(id, fd)); }
async function _updateAffiliate(id: string, fd: FormData) {
  const user = await requirePermission("affiliates.view");
  const p = z.object({ name: z.string().trim().min(2, "Informe o nome"), phone: optStr, document: optStr, maxPercent: optPct, notes: optStr, newPassword: optStr }).safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  const set: Partial<typeof t.affiliates.$inferInsert> = { name: p.data.name, phone: p.data.phone, document: p.data.document, notes: p.data.notes, maxPercent: p.data.maxPercent === null ? null : p.data.maxPercent.toFixed(2) };
  if (p.data.newPassword) { assertStrongPassword(p.data.newPassword); set.passwordHash = await hashPassword(p.data.newPassword); }
  await db.update(t.affiliates).set(set).where(eq(t.affiliates.id, id));
  await audit(user.id, "update", "affiliate", id, `Afiliado ${p.data.name} atualizado${p.data.newPassword ? " (senha redefinida)" : ""}`);
  reval(id);
}

export async function updateAffiliateBank(id: string, fd: FormData) { return run(() => _updateAffiliateBank(id, fd)); }
async function _updateAffiliateBank(id: string, fd: FormData) {
  const user = await requirePermission("affiliates.view");
  const p = z.object({ bankName: optStr, bankAgency: optStr, bankAccount: optStr, pixKey: optStr, holderName: optStr, holderDocument: optStr }).safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  if (!p.data.pixKey && !(p.data.bankName && p.data.bankAccount)) throw new Error("Informe uma chave Pix ou banco e conta.");
  if (!p.data.holderName) throw new Error("Informe o nome do titular da conta.");
  await db.update(t.affiliates).set(p.data).where(eq(t.affiliates.id, id));
  await audit(user.id, "update", "affiliate", id, "Dados bancários do afiliado atualizados");
  reval(id);
}

export async function setAffiliateStatus(id: string, status: "ATIVO" | "BLOQUEADO") { return run(() => _setAffiliateStatus(id, status)); }
async function _setAffiliateStatus(id: string, status: "ATIVO" | "BLOQUEADO") {
  const user = await requirePermission("affiliates.view");
  await db.update(t.affiliates).set({ status }).where(eq(t.affiliates.id, id));
  await audit(user.id, "update", "affiliate", id, status === "ATIVO" ? "Afiliado aprovado/ativado" : "Afiliado bloqueado");
  reval(id);
}

/** Liga um lead ou cliente que já está no CRM a um afiliado (ex.: indicação que chegou pelo WhatsApp). */
export async function linkReferral(fd: FormData) { return run(() => _linkReferral(fd)); }
async function _linkReferral(fd: FormData) {
  const user = await requirePermission("affiliates.view");
  const p = z.object({ affiliateId: z.string().min(1, "Escolha o afiliado"), target: z.string().min(3, "Escolha o lead ou cliente"), commissionPercent: optPct, discountPercent: optPct, since: optStr }).safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  const [kind, targetId] = p.data.target.split(":");
  const [aff] = await db.select().from(t.affiliates).where(eq(t.affiliates.id, p.data.affiliateId));
  if (!aff) throw new Error("Afiliado não encontrado.");
  let leadId: string | null = null, clientId: string | null = null, name = "", company: string | null = null, phone: string | null = null, email: string | null = null;
  if (kind === "lead") {
    const [l] = await db.select().from(t.leads).where(eq(t.leads.id, targetId)); if (!l) throw new Error("Lead não encontrado.");
    leadId = l.id; name = l.name; company = l.company; phone = l.phone; email = l.email;
    const [c] = await db.select({ id: t.clients.id }).from(t.clients).where(eq(t.clients.leadId, l.id)); clientId = c?.id ?? null;
  } else {
    const [c] = await db.select().from(t.clients).where(eq(t.clients.id, targetId)); if (!c) throw new Error("Cliente não encontrado.");
    clientId = c.id; leadId = c.leadId; name = c.name; company = c.company; phone = c.whatsapp ?? c.phone; email = c.email;
  }
  const dup = await db.select({ id: t.affiliateReferrals.id }).from(t.affiliateReferrals).where(leadId ? eq(t.affiliateReferrals.leadId, leadId) : eq(t.affiliateReferrals.clientId, clientId!));
  const dupC = clientId ? await db.select({ id: t.affiliateReferrals.id }).from(t.affiliateReferrals).where(eq(t.affiliateReferrals.clientId, clientId)) : [];
  if (dup.length || dupC.length) throw new Error("Este lead/cliente já está ligado a um afiliado.");
  const s = await getAffiliateSettings();
  const commission = p.data.commissionPercent ?? s.defaultCommission;
  const discount = p.data.discountPercent ?? 0;
  const since = p.data.since ? new Date(p.data.since + "T00:00:00") : new Date();
  await db.insert(t.affiliateReferrals).values({ affiliateId: aff.id, leadId, clientId, name, company, phone, email, commissionPercent: commission.toFixed(2), discountPercent: discount.toFixed(2), createdAt: since });
  await audit(user.id, "create", "affiliate_referral", aff.id, `${name} ligado ao afiliado ${aff.name} (${commission}% de comissão)`);
  await syncCommissions();
  reval(aff.id);
}

export async function removeReferral(referralId: string) { return run(() => _removeReferral(referralId)); }
async function _removeReferral(referralId: string) {
  const user = await requirePermission("affiliates.view");
  const [r] = await db.select().from(t.affiliateReferrals).where(eq(t.affiliateReferrals.id, referralId));
  if (!r) return;
  const comms = await db.select({ id: t.affiliateCommissions.id }).from(t.affiliateCommissions).where(and(eq(t.affiliateCommissions.referralId, referralId), eq(t.affiliateCommissions.status, "ATIVA")));
  if (comms.length) throw new Error("Esta indicação já gerou comissão. Ela não pode ser removida.");
  await db.delete(t.affiliateReferrals).where(eq(t.affiliateReferrals.id, referralId));
  await audit(user.id, "delete", "affiliate_referral", r.affiliateId, `Indicação ${r.name} desvinculada do afiliado`);
  reval(r.affiliateId);
}

export async function markWithdrawalPaid(id: string, fd: FormData) { return run(() => _markWithdrawalPaid(id, fd)); }
async function _markWithdrawalPaid(id: string, fd: FormData) {
  const user = await requirePermission("affiliates.payouts");
  const [w] = await db.select().from(t.affiliateWithdrawals).where(eq(t.affiliateWithdrawals.id, id));
  if (!w || w.status !== "PENDENTE") throw new Error("Este saque já foi processado.");
  let receiptUrl: string | null = null;
  const file = fd.get("receipt");
  if (file instanceof File && file.size > 0) { if (file.size > 10 * 1024 * 1024) throw new Error("Comprovante com no máximo 10 MB."); receiptUrl = (await saveFile(file, "afiliados")).url; }
  const notes = String(fd.get("notes") ?? "").trim() || null;
  const res = await db.update(t.affiliateWithdrawals).set({ status: "PAGO", receiptUrl, notes, processedAt: new Date(), processedBy: user.id }).where(and(eq(t.affiliateWithdrawals.id, id), eq(t.affiliateWithdrawals.status, "PENDENTE"))).returning();
  if (!res.length) throw new Error("Este saque já foi processado.");
  await audit(user.id, "update", "affiliate_withdrawal", id, `Saque de R$ ${num(w.amount).toFixed(2)} marcado como pago`);
  reval(w.affiliateId);
}

export async function rejectWithdrawal(id: string, fd: FormData) { return run(() => _rejectWithdrawal(id, fd)); }
async function _rejectWithdrawal(id: string, fd: FormData) {
  const user = await requirePermission("affiliates.payouts");
  const reason = String(fd.get("notes") ?? "").trim();
  if (!reason) throw new Error("Explique o motivo para o afiliado.");
  const res = await db.update(t.affiliateWithdrawals).set({ status: "RECUSADO", notes: reason, processedAt: new Date(), processedBy: user.id }).where(and(eq(t.affiliateWithdrawals.id, id), eq(t.affiliateWithdrawals.status, "PENDENTE"))).returning();
  if (!res.length) throw new Error("Este saque já foi processado.");
  await audit(user.id, "update", "affiliate_withdrawal", id, `Saque recusado: ${reason}`);
  reval(res[0].affiliateId);
}

export async function saveProgramSettings(fd: FormData) { return run(() => _saveProgramSettings(fd)); }
async function _saveProgramSettings(fd: FormData) {
  const user = await requirePermission("affiliates.payouts");
  const n = (k: string, min: number, max: number, label: string) => { const v = num(fd.get(k)); if (!(v >= min && v <= max)) throw new Error(`${label}: valor entre ${min} e ${max}.`); return v; };
  const maxPercent = n("maxPercent", 0, 100, "Percentual total");
  const defaultCommission = n("defaultCommission", 0, 100, "Comissão sugerida");
  if (defaultCommission > maxPercent) throw new Error("A comissão sugerida não pode ser maior que o percentual total.");
  const v = { maxPercent, defaultCommission, releaseDays: Math.round(n("releaseDays", 0, 365, "Dias para liberar")), minWithdrawal: n("minWithdrawal", 0, 1_000_000, "Saque mínimo"), selfSignup: fd.get("selfSignup") === "on" };
  await saveAffiliateSettings(v);
  await audit(user.id, "update", "settings", "affiliates", "Regras do programa de afiliados atualizadas", v);
  reval();
}

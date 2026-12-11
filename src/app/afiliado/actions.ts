"use server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, t } from "@/db";
import { run } from "@/lib/affiliates/result";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { assertStrongPassword, passwordError } from "@/lib/password";
import { LOCK_MESSAGE, clearLoginFailures, loginBlocked, registerLoginFailure } from "@/lib/login-guard";
import { optStr } from "@/lib/zod";
import { num } from "@/lib/format";
import { notifyManagers } from "@/lib/notify";
import { createAffiliateSession, destroyAffiliateSession, requireAffiliate } from "@/lib/affiliates/session";
import { getAffiliateSettings } from "@/lib/affiliates/settings";
import { saveFile } from "@/lib/storage";
import { maxPercentOf, newLinkCode, requestWithdrawal } from "@/lib/affiliates/core";

export type FormState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;
const obj = (fd: FormData) => Object.fromEntries(fd.entries()) as Record<string, string>;

export async function affiliateLogin(_: FormState, fd: FormData): Promise<FormState> {
  const p = z.object({ email: z.email("E-mail inválido"), password: z.string().min(1, "Informe a senha") }).safeParse(obj(fd));
  const values = { email: String(fd.get("email") ?? "") };
  if (!p.success) return { error: p.error.issues[0].message, values };
  if (await loginBlocked("affiliate", p.data.email)) return { error: LOCK_MESSAGE, values };
  const [a] = await db.select().from(t.affiliates).where(eq(t.affiliates.email, p.data.email.toLowerCase().trim()));
  if (!a || !(await verifyPassword(p.data.password, a.passwordHash))) {
    await registerLoginFailure("affiliate", p.data.email);
    return { error: "E-mail ou senha incorretos.", values };
  }
  await clearLoginFailures("affiliate", p.data.email);
  if (a.status === "PENDENTE") return { error: "Seu cadastro ainda está em análise pela Forte. Avisaremos quando for aprovado.", values };
  if (a.status !== "ATIVO") return { error: "Seu acesso está bloqueado. Fale com a Forte Company.", values };
  await db.update(t.affiliates).set({ lastLoginAt: new Date() }).where(eq(t.affiliates.id, a.id));
  await createAffiliateSession(a.id);
  redirect("/afiliado");
}

export async function affiliateSignup(_: FormState, fd: FormData): Promise<FormState> {
  const settings = await getAffiliateSettings();
  if (!settings.selfSignup) return { error: "O cadastro está fechado no momento. Fale com a Forte Company." };
  const p = z.object({ name: z.string().trim().min(3, "Informe seu nome completo"), email: z.email("E-mail inválido"), phone: z.string().trim().min(10, "Informe seu WhatsApp com DDD"), document: optStr, password: z.string().refine((v) => !passwordError(v), passwordError("") ?? "") }).safeParse(obj(fd));
  const { password: _pw, ...values } = obj(fd); void _pw; // devolve o que foi digitado (menos a senha) para não apagar o formulário
  if (!p.success) return { error: p.error.issues[0].message, values };
  const email = p.data.email.toLowerCase().trim();
  const [exists] = await db.select({ id: t.affiliates.id }).from(t.affiliates).where(eq(t.affiliates.email, email));
  if (exists) return { error: "Já existe um cadastro com este e-mail. Use a tela de entrar.", values };
  await db.insert(t.affiliates).values({ name: p.data.name, email, phone: p.data.phone, document: p.data.document, passwordHash: await hashPassword(p.data.password), status: "PENDENTE" });
  await notifyManagers("Novo pedido de afiliado", `${p.data.name} quer ser afiliado da Forte. Aprove em Afiliados.`, "/afiliados", "info");
  return { ok: "Cadastro enviado! A equipe da Forte vai analisar e liberar seu acesso." };
}

export async function affiliateLogout() { await destroyAffiliateSession(); redirect("/afiliado/entrar"); }

/** Cria um novo link com a divisão escolhida (comissão + desconto ≤ teto). O mais recente ativo é o "link atual". */
export async function createMyLink(fd: FormData) { return run(() => _createMyLink(fd)); }
async function _createMyLink(fd: FormData) {
  const a = await requireAffiliate();
  const settings = await getAffiliateSettings();
  const max = maxPercentOf(a, settings.maxPercent);
  const commission = num(fd.get("commission")); const discount = num(fd.get("discount"));
  if (commission < 0 || discount < 0) throw new Error("Os percentuais não podem ser negativos.");
  if (commission + discount > max + 0.001) throw new Error(`A soma da comissão e do desconto não pode passar de ${max}%.`);
  if (commission === 0 && discount === 0) throw new Error("Defina a sua comissão e/ou o desconto do indicado.");
  await db.insert(t.affiliateLinks).values({ affiliateId: a.id, code: newLinkCode(), commissionPercent: commission.toFixed(2), discountPercent: discount.toFixed(2) });
  revalidatePath("/afiliado");
}

export async function toggleMyLink(linkId: string, active: boolean) { return run(() => _toggleMyLink(linkId, active)); }
async function _toggleMyLink(linkId: string, active: boolean) {
  const a = await requireAffiliate();
  await db.update(t.affiliateLinks).set({ active }).where(and(eq(t.affiliateLinks.id, linkId), eq(t.affiliateLinks.affiliateId, a.id)));
  revalidatePath("/afiliado");
}

const bankSchema = z.object({ bankName: optStr, bankAgency: optStr, bankAccount: optStr, pixKey: optStr, holderName: optStr, holderDocument: optStr });
export async function updateMyBank(fd: FormData) { return run(() => _updateMyBank(fd)); }
async function _updateMyBank(fd: FormData) {
  const a = await requireAffiliate();
  const p = bankSchema.safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  if (!p.data.pixKey && !(p.data.bankName && p.data.bankAccount)) throw new Error("Informe uma chave Pix ou banco e conta.");
  if (!p.data.holderName) throw new Error("Informe o nome do titular da conta.");
  await db.update(t.affiliates).set(p.data).where(eq(t.affiliates.id, a.id));
  revalidatePath("/afiliado");
}

export async function updateMyProfile(fd: FormData) { return run(() => _updateMyProfile(fd)); }
async function _updateMyProfile(fd: FormData) {
  const a = await requireAffiliate();
  const p = z.object({ name: z.string().trim().min(3, "Informe seu nome"), phone: optStr, document: optStr, currentPassword: optStr, newPassword: optStr }).safeParse(obj(fd));
  if (!p.success) throw new Error(p.error.issues[0].message);
  const set: Partial<typeof t.affiliates.$inferInsert> = { name: p.data.name, phone: p.data.phone, document: p.data.document };
  if (p.data.newPassword) {
    assertStrongPassword(p.data.newPassword);
    const [full] = await db.select({ h: t.affiliates.passwordHash }).from(t.affiliates).where(eq(t.affiliates.id, a.id));
    if (!p.data.currentPassword || !(await verifyPassword(p.data.currentPassword, full.h))) throw new Error("A senha atual está incorreta.");
    set.passwordHash = await hashPassword(p.data.newPassword);
  }
  await db.update(t.affiliates).set(set).where(eq(t.affiliates.id, a.id));
  revalidatePath("/afiliado");
}

export async function updateMyPassword(fd: FormData) { return run(() => _updateMyPassword(fd)); }
async function _updateMyPassword(fd: FormData) {
  const a = await requireAffiliate();
  const cur = String(fd.get("currentPassword") ?? ""), next = String(fd.get("newPassword") ?? ""), conf = String(fd.get("confirmPassword") ?? "");
  assertStrongPassword(next);
  if (next !== conf) throw new Error("As senhas novas não conferem.");
  const [full] = await db.select({ h: t.affiliates.passwordHash }).from(t.affiliates).where(eq(t.affiliates.id, a.id));
  if (!(await verifyPassword(cur, full.h))) throw new Error("A senha atual está incorreta.");
  await db.update(t.affiliates).set({ passwordHash: await hashPassword(next) }).where(eq(t.affiliates.id, a.id));
}

export async function requestMyWithdrawal(fd: FormData) { return run(() => _requestMyWithdrawal(fd)); }
async function _requestMyWithdrawal(fd: FormData) {
  const a = await requireAffiliate();
  const nf = fd.get("invoice");
  if (!(nf instanceof File) || nf.size === 0) throw new Error("Anexe a nota fiscal do valor do saque para podermos declarar os impostos.");
  if (nf.size > 10 * 1024 * 1024) throw new Error("A nota fiscal pode ter no máximo 10 MB.");
  if (!/^(application\/pdf|image\/|application\/xml|text\/xml)/.test(nf.type || "") && !/\.(pdf|xml|png|jpe?g|webp)$/i.test(nf.name)) throw new Error("Envie a nota fiscal em PDF, XML ou imagem.");
  const saved = await saveFile(nf, "afiliados/notas-fiscais");
  const { withdrawal } = await requestWithdrawal(a.id, num(fd.get("amount")), { url: saved.url, name: saved.name });
  await notifyManagers("Pedido de saque de afiliado", `${a.name} pediu um saque de R$ ${Number(withdrawal.amount).toFixed(2).replace(".", ",")}.`, "/afiliados", "warning");
  revalidatePath("/afiliado");
}

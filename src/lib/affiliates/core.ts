import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, t } from "@/db";
import { createId } from "@/lib/id";
import { num } from "@/lib/format";
import { getAffiliateSettings } from "./settings";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Código curto e legível para o link (sem caracteres confundíveis). */
export function newLinkCode() {
  const A = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = createId(12);
  let out = "";
  for (let i = 0; i < 10; i++) out += A[(raw.charCodeAt(i) * 7 + i * 13) % A.length];
  return out;
}

export function maxPercentOf(a: { maxPercent: string | null }, fallback: number) {
  return a.maxPercent !== null && a.maxPercent !== undefined ? num(a.maxPercent) : fallback;
}

/**
 * Mantém as comissões em dia sem mexer no Financeiro. Regra: comissão ÚNICA por indicação.
 * 1) liga a indicação ao cliente quando o lead indicado vira cliente (venda fechada);
 * 2) no 1º pagamento do cliente indicado (a partir da data da indicação), cria a comissão:
 *    % da indicação × valor do contrato (total - desconto; sem contrato, o valor do cliente);
 * 3) se esse pagamento for removido do Financeiro, a comissão é refeita sobre o próximo pagamento
 *    ou deixa de existir se não houver nenhum.
 * Idempotente (referral_id único) — pode rodar a cada abertura de painel.
 */
export async function syncCommissions() {
  const { releaseDays } = await getAffiliateSettings();
  await db.execute(sql`
    UPDATE affiliate_referrals r SET client_id = c.id
    FROM clients c
    WHERE r.client_id IS NULL AND r.lead_id IS NOT NULL AND c.lead_id = r.lead_id
      AND NOT EXISTS (SELECT 1 FROM affiliate_referrals x WHERE x.client_id = c.id)`);
  await db.execute(sql`DELETE FROM affiliate_commissions WHERE payment_id IS NULL AND status = 'ATIVA'`);
  await db.execute(sql`
    INSERT INTO affiliate_commissions (id, affiliate_id, referral_id, payment_id, client_id, base_amount, percent, amount, paid_at, release_at, status)
    SELECT substr(md5(random()::text || r.id), 1, 20), r.affiliate_id, r.id, fp.id, r.client_id, base.v, r.commission_percent,
           round(base.v * r.commission_percent / 100, 2), fp.paid_at, fp.paid_at + make_interval(days => ${releaseDays}), 'ATIVA'
    FROM affiliate_referrals r
    JOIN clients c ON c.id = r.client_id
    LEFT JOIN contracts k ON k.client_id = c.id AND k.status <> 'CANCELADO'
    CROSS JOIN LATERAL (SELECT greatest(coalesce(k.total_value - k.discount, c.contract_value, 0), 0) AS v) base
    JOIN LATERAL (
      SELECT p.id, p.paid_at FROM payments p
      WHERE p.client_id = r.client_id AND p.amount > 0 AND p.paid_at >= date_trunc('day', r.created_at)
      ORDER BY p.paid_at, p.created_at LIMIT 1
    ) fp ON true
    WHERE r.commission_percent > 0 AND base.v > 0
    ON CONFLICT (referral_id) DO NOTHING`);
}

export type Balance = { activeAccounts: number; total: number; released: number; toRelease: number; paidOut: number; pendingWithdrawals: number; available: number };

export async function getBalance(affiliateId: string): Promise<Balance> {
  const now = new Date();
  const [comms, wds, refs] = await Promise.all([
    db.select({ amount: t.affiliateCommissions.amount, releaseAt: t.affiliateCommissions.releaseAt }).from(t.affiliateCommissions).where(and(eq(t.affiliateCommissions.affiliateId, affiliateId), eq(t.affiliateCommissions.status, "ATIVA"))),
    db.select({ amount: t.affiliateWithdrawals.amount, status: t.affiliateWithdrawals.status }).from(t.affiliateWithdrawals).where(eq(t.affiliateWithdrawals.affiliateId, affiliateId)),
    db.select({ status: t.clients.status }).from(t.affiliateReferrals).innerJoin(t.clients, eq(t.clients.id, t.affiliateReferrals.clientId)).where(eq(t.affiliateReferrals.affiliateId, affiliateId)),
  ]);
  const total = r2(comms.reduce((s, c) => s + num(c.amount), 0));
  const released = r2(comms.filter((c) => c.releaseAt <= now).reduce((s, c) => s + num(c.amount), 0));
  const paidOut = r2(wds.filter((w) => w.status === "PAGO").reduce((s, w) => s + num(w.amount), 0));
  const pendingWithdrawals = r2(wds.filter((w) => w.status === "PENDENTE").reduce((s, w) => s + num(w.amount), 0));
  return {
    activeAccounts: refs.filter((r) => r.status === "ATIVO" || r.status === "ONBOARDING").length,
    total, released, toRelease: r2(total - released), paidOut, pendingWithdrawals,
    available: Math.max(0, r2(released - paidOut - pendingWithdrawals)),
  };
}

/** Situação da indicação, em linguagem simples, a partir do lead/cliente ligado a ela. */
export function referralStatus(r: { clientStatus: string | null; leadLost: boolean | null; leadId: string | null; clientId: string | null }) {
  if (r.clientId) {
    if (r.clientStatus === "ATIVO" || r.clientStatus === "ONBOARDING") return { label: "Cliente ativo", tone: "green" as const };
    if (r.clientStatus === "PAUSADO") return { label: "Pausado", tone: "amber" as const };
    return { label: "Encerrado", tone: "gray" as const };
  }
  if (r.leadLost) return { label: "Não fechou", tone: "red" as const };
  if (r.leadId) return { label: "Em negociação", tone: "blue" as const };
  return { label: "Indicado", tone: "gray" as const };
}

/** Tudo o que o painel do afiliado mostra. Usado pelo portal e pela visão do administrador. */
export async function getPanelData(affiliateId: string) {
  await syncCommissions();
  const [affiliate] = await db.select().from(t.affiliates).where(eq(t.affiliates.id, affiliateId));
  if (!affiliate) return null;
  const settings = await getAffiliateSettings();
  const [balance, links, referrals, commissions, withdrawals] = await Promise.all([
    getBalance(affiliateId),
    db.select().from(t.affiliateLinks).where(eq(t.affiliateLinks.affiliateId, affiliateId)).orderBy(desc(t.affiliateLinks.createdAt)),
    db.select({
      id: t.affiliateReferrals.id, name: t.affiliateReferrals.name, company: t.affiliateReferrals.company, createdAt: t.affiliateReferrals.createdAt,
      commissionPercent: t.affiliateReferrals.commissionPercent, discountPercent: t.affiliateReferrals.discountPercent,
      leadId: t.affiliateReferrals.leadId, clientId: t.affiliateReferrals.clientId, linkId: t.affiliateReferrals.linkId,
      clientStatus: t.clients.status, service: t.clients.service, leadLost: t.pipelineStages.isLost,
    }).from(t.affiliateReferrals)
      .leftJoin(t.clients, eq(t.clients.id, t.affiliateReferrals.clientId))
      .leftJoin(t.leads, eq(t.leads.id, t.affiliateReferrals.leadId))
      .leftJoin(t.pipelineStages, eq(t.pipelineStages.id, t.leads.stageId))
      .where(eq(t.affiliateReferrals.affiliateId, affiliateId)).orderBy(desc(t.affiliateReferrals.createdAt)),
    db.select().from(t.affiliateCommissions).where(eq(t.affiliateCommissions.affiliateId, affiliateId)).orderBy(desc(t.affiliateCommissions.paidAt)),
    db.select().from(t.affiliateWithdrawals).where(eq(t.affiliateWithdrawals.affiliateId, affiliateId)).orderBy(desc(t.affiliateWithdrawals.requestedAt)),
  ]);
  const now = new Date();
  const statement = referrals.map((r) => {
    const cs = commissions.filter((c) => c.referralId === r.id && c.status === "ATIVA");
    return {
      id: r.id, name: r.company ? `${r.name} · ${r.company}` : r.name, service: r.service, createdAt: r.createdAt,
      percent: num(r.commissionPercent), discount: num(r.discountPercent),
      commission: r2(cs.reduce((s, c) => s + num(c.amount), 0)), saleValue: cs.length ? num(cs[0].baseAmount) : null,
      releaseAt: cs[0]?.releaseAt ?? null,
      status: referralStatus(r),
    };
  });
  const future = commissions.filter((c) => c.status === "ATIVA" && c.releaseAt > now).map((c) => ({ id: c.id, releaseAt: c.releaseAt, amount: num(c.amount), name: referrals.find((r) => r.id === c.referralId)?.name ?? "—" }))
    .sort((a, b) => +a.releaseAt - +b.releaseAt);
  const { passwordHash: _pw, ...safeAffiliate } = affiliate; void _pw; // nunca vai para o navegador
  return {
    affiliate: safeAffiliate, settings, balance,
    maxPercent: maxPercentOf(affiliate, settings.maxPercent),
    links: links.map((l) => ({ id: l.id, code: l.code, active: l.active, clicks: l.clicks, createdAt: l.createdAt, referrals: referrals.filter((r) => r.linkId === l.id).length, commissionPercent: num(l.commissionPercent), discountPercent: num(l.discountPercent) })),
    statement, future,
    withdrawals: withdrawals.map((w) => ({ id: w.id, amount: num(w.amount), status: w.status, bank: w.bank, receiptUrl: w.receiptUrl, invoiceUrl: w.invoiceUrl, invoiceName: w.invoiceName, notes: w.notes, requestedAt: w.requestedAt, processedAt: w.processedAt })),
  };
}
export type PanelData = NonNullable<Awaited<ReturnType<typeof getPanelData>>>;

/** Cria lead + indicação a partir do formulário público do link. */
export async function createReferralFromLink(code: string, d: { name: string; company: string | null; phone: string; email: string | null; message: string | null }) {
  const [link] = await db.select().from(t.affiliateLinks).where(eq(t.affiliateLinks.code, code));
  if (!link || !link.active) throw new Error("Este link de indicação não está mais ativo.");
  const [aff] = await db.select().from(t.affiliates).where(eq(t.affiliates.id, link.affiliateId));
  if (!aff || aff.status !== "ATIVO") throw new Error("Este link de indicação não está mais ativo.");
  const digits = d.phone.replace(/\D/g, "");
  if (digits.length < 10) throw new Error("Informe um WhatsApp válido, com DDD.");
  // evita duplicar quando a pessoa envia o formulário duas vezes
  const dup = await db.select({ id: t.affiliateReferrals.id }).from(t.affiliateReferrals)
    .where(and(eq(t.affiliateReferrals.affiliateId, aff.id), sql`regexp_replace(coalesce(${t.affiliateReferrals.phone}, ''), '\\D', '', 'g') = ${digits}`));
  if (dup.length) return { duplicated: true, affiliateName: aff.name, discount: num(link.discountPercent) };

  const [stage] = await db.select().from(t.pipelineStages).where(eq(t.pipelineStages.isDefault, true)).limit(1);
  const fallback = stage ?? (await db.select().from(t.pipelineStages).orderBy(t.pipelineStages.order).limit(1))[0];
  if (!fallback) throw new Error("O CRM ainda não está configurado para receber indicações.");
  let [source] = await db.select().from(t.leadSources).where(eq(t.leadSources.name, "Indicação"));
  if (!source) [source] = await db.insert(t.leadSources).values({ name: "Indicação" }).onConflictDoNothing().returning();
  const disc = num(link.discountPercent);
  const notes = [`Indicado pelo afiliado ${aff.name} (link ${link.code}).`, disc > 0 ? `Desconto prometido ao indicado: ${disc}%.` : null, d.message ? `Mensagem: ${d.message}` : null].filter(Boolean).join("\n");
  const [lead] = await db.insert(t.leads).values({ name: d.name, company: d.company, phone: d.phone, email: d.email, notes, stageId: fallback.id, sourceId: source?.id ?? null }).returning();
  await db.insert(t.interactions).values({ leadId: lead.id, type: "sistema", content: `Lead indicado pelo afiliado ${aff.name}.` });
  await db.insert(t.affiliateReferrals).values({ affiliateId: aff.id, linkId: link.id, leadId: lead.id, name: d.name, company: d.company, email: d.email, phone: d.phone, commissionPercent: link.commissionPercent, discountPercent: link.discountPercent });
  const { notifyManagers } = await import("@/lib/notify");
  await notifyManagers("Nova indicação de afiliado", `${d.name}${d.company ? ` (${d.company})` : ""} — indicado por ${aff.name}`, "/pipeline", "success");
  return { duplicated: false, affiliateName: aff.name, discount: disc };
}

/** Pedido de saque: trava por afiliado para não sacar duas vezes o mesmo saldo. */
export async function requestWithdrawal(affiliateId: string, amount: number, invoice?: { url: string; name: string }) {
  const settings = await getAffiliateSettings();
  await syncCommissions();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"aff:" + affiliateId}))`);
    const [a] = await tx.select().from(t.affiliates).where(eq(t.affiliates.id, affiliateId));
    if (!a) throw new Error("Afiliado não encontrado.");
    if (!a.pixKey && !(a.bankName && a.bankAccount)) throw new Error("Cadastre seus dados bancários (ou chave Pix) antes de sacar.");
    const [c] = await tx.select({ v: sql<string>`coalesce(sum(${t.affiliateCommissions.amount}), 0)` }).from(t.affiliateCommissions)
      .where(and(eq(t.affiliateCommissions.affiliateId, affiliateId), eq(t.affiliateCommissions.status, "ATIVA"), sql`${t.affiliateCommissions.releaseAt} <= now()`));
    const [w] = await tx.select({ v: sql<string>`coalesce(sum(${t.affiliateWithdrawals.amount}), 0)` }).from(t.affiliateWithdrawals)
      .where(and(eq(t.affiliateWithdrawals.affiliateId, affiliateId), inArray(t.affiliateWithdrawals.status, ["PAGO", "PENDENTE"])));
    const available = r2(num(c.v) - num(w.v));
    const value = r2(amount);
    if (!(value > 0)) throw new Error("Informe o valor do saque.");
    if (value < settings.minWithdrawal) throw new Error(`O saque mínimo é de R$ ${settings.minWithdrawal.toFixed(2).replace(".", ",")}.`);
    if (value > available + 0.001) throw new Error("O valor é maior que o seu saldo disponível.");
    const bank = { bankName: a.bankName, bankAgency: a.bankAgency, bankAccount: a.bankAccount, pixKey: a.pixKey, holderName: a.holderName, holderDocument: a.holderDocument };
    const [row] = await tx.insert(t.affiliateWithdrawals).values({ affiliateId, amount: value.toFixed(2), bank, invoiceUrl: invoice?.url ?? null, invoiceName: invoice?.name ?? null }).returning();
    return { withdrawal: row, affiliateName: a.name };
  });
}

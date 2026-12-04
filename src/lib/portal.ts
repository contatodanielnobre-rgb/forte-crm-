import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db, t } from "@/db";
import { createId } from "@/lib/id";
import { approvalPath } from "@/lib/approvals/shared";
import { socialPath } from "@/lib/social/shared";
import { JOURNEY_STEPS, journeyProgress } from "@/lib/services/journey";
import { recalcInstallmentStatuses } from "@/lib/services/finance";
import { getBillingSettings, pixForInstallment } from "@/lib/services/billing";

/** Portal do cliente: uma página só, sem login, onde o cliente vê o andamento, as aprovações, os relatórios e as parcelas.
 *  Quem tem o link vê; o link pode ser trocado a qualquer momento pela equipe (o antigo para de funcionar). */

export const portalPath = (token: string) => `/portal/${token}`;

export async function ensurePortalToken(clientId: string): Promise<string> {
  const [c] = await db.select({ token: t.clients.portalToken }).from(t.clients).where(eq(t.clients.id, clientId));
  if (!c) throw new Error("Cliente não encontrado.");
  if (c.token) return c.token;
  return regeneratePortalToken(clientId);
}

export async function regeneratePortalToken(clientId: string): Promise<string> {
  const token = createId(24);
  await db.update(t.clients).set({ portalToken: token }).where(eq(t.clients.id, clientId));
  return token;
}

export async function disablePortal(clientId: string) {
  await db.update(t.clients).set({ portalToken: null }).where(eq(t.clients.id, clientId));
}

export async function portalData(token: string) {
  if (!/^[a-z0-9]{20,40}$/.test(token)) return null;
  const client = await db.query.clients.findFirst({
    where: eq(t.clients.portalToken, token),
    with: { owner: { columns: { name: true, phone: true } }, journeySteps: true, contract: true },
  });
  if (!client || client.status === "ENCERRADO") return null;
  await recalcInstallmentStatuses(client.id).catch(() => undefined);
  const now = new Date();
  const [installments, reports, appointments, approvals, campaigns] = await Promise.all([
    db.select().from(t.installments).where(eq(t.installments.clientId, client.id)).orderBy(asc(t.installments.number)),
    db.select().from(t.reports).where(and(eq(t.reports.clientId, client.id), eq(t.reports.status, "ENTREGUE"))).orderBy(desc(t.reports.deliveredAt)).limit(12),
    db.query.appointments.findMany({ where: and(eq(t.appointments.clientId, client.id), eq(t.appointments.status, "AGENDADO"), gte(t.appointments.startAt, now)), orderBy: [asc(t.appointments.startAt)], limit: 5 }),
    db.select().from(t.approvals).where(and(eq(t.approvals.clientId, client.id), gte(t.approvals.expiresAt, now))).orderBy(desc(t.approvals.createdAt)).limit(10),
    db.select().from(t.socialCampaigns).where(eq(t.socialCampaigns.clientId, client.id)).orderBy(desc(t.socialCampaigns.createdAt)).limit(6),
  ]);
  const reportDocs = reports.length
    ? await db.select().from(t.documents).where(and(inArray(t.documents.reportId, reports.map((r) => r.id)), isNotNull(t.documents.url)))
    : [];
  const pendingSocial = campaigns.length
    ? await db.select({ campaignId: t.socialItems.campaignId, stage: t.socialItems.stage }).from(t.socialItems).where(and(inArray(t.socialItems.campaignId, campaigns.map((c) => c.id)), eq(t.socialItems.decision, "PENDENTE")))
    : [];

  const journey = JOURNEY_STEPS.map((d) => {
    const s = client.journeySteps.find((x) => x.key === d.key);
    return { key: d.key, label: d.label, description: d.description, recurring: !!d.recurring, status: s?.status ?? "PENDENTE" };
  });
  const open = installments.filter((i) => i.status !== "CANCELADO");
  const billing = await getBillingSettings();
  const paidRows = open.length ? await db.select({ id: t.payments.installmentId, amount: t.payments.amount }).from(t.payments).where(inArray(t.payments.installmentId, open.map((i) => i.id))) : [];
  const remaining = (i: (typeof open)[number]) => Math.max(0, Number(i.amount ?? 0) - paidRows.filter((p) => p.id === i.id).reduce((s, p) => s + Number(p.amount ?? 0), 0));
  return {
    client: { name: client.name, company: client.company, service: client.service },
    owner: client.owner ? { name: client.owner.name, phone: client.owner.phone } : null,
    progress: journeyProgress(client.journeySteps),
    journey,
    contract: client.contract ? { startDate: client.contract.startDate, endDate: client.contract.endDate } : null,
    installments: open.map((i) => ({ id: i.id, number: i.number, description: i.description, amount: i.amount, dueDate: i.dueDate, status: i.status, pix: i.status !== "PAGO" ? pixForInstallment(billing, { id: i.id, amount: remaining(i).toFixed(2) }) : null })),
    reports: reports.map((r) => ({
      id: r.id, title: r.title, periodLabel: r.periodLabel, deliveredAt: r.deliveredAt, observations: r.observations, indicators: r.indicators ?? {},
      files: reportDocs.filter((d) => d.reportId === r.id && /^https?:\/\//.test(d.url)).map((d) => ({ name: d.name, url: d.url })),
    })),
    appointments: appointments.map((a) => ({ id: a.id, title: a.title, startAt: a.startAt, link: a.link ?? null })),
    approvals: approvals.filter((a) => a.status !== "ENCERRADO").map((a) => ({ id: a.id, title: a.title, status: a.status, href: approvalPath(a) })),
    social: campaigns.map((c) => {
      const pend = pendingSocial.filter((p) => p.campaignId === c.id);
      const stage = pend.some((p) => p.stage === "ENTREGA") ? "ENTREGA" : "ROTEIRO";
      return { id: c.id, name: c.name, pending: pend.length, href: socialPath(c.token, pend.length ? (stage as "ENTREGA" | "ROTEIRO") : undefined) };
    }),
  };
}
export type PortalData = NonNullable<Awaited<ReturnType<typeof portalData>>>;

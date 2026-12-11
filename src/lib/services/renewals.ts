import { and, asc, eq, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { addDays, differenceInCalendarDays, format } from "date-fns";
import { db, t } from "@/db";
import { notify } from "@/lib/notify";

/** Renovação de contratos: lista quem está perto do fim da vigência e avisa a equipe (30 dias, 7 dias e no vencimento). */

export type Renewal = {
  contractId: string; clientId: string; clientName: string; company: string | null;
  ownerId: string | null; ownerName: string | null; endDate: Date; daysLeft: number; value: string | null;
};

const ACTIVE_CLIENT = ["ONBOARDING", "ATIVO", "PAUSADO"] as const;

export async function upcomingRenewals(opts: { ownerId?: string; days?: number } = {}): Promise<Renewal[]> {
  const days = opts.days ?? 60;
  const now = new Date();
  const rows = await db.select({
    contractId: t.contracts.id, clientId: t.clients.id, clientName: t.clients.name, company: t.clients.company,
    ownerId: t.clients.ownerId, ownerName: t.users.name, endDate: t.contracts.endDate, value: t.contracts.totalValue,
  }).from(t.contracts)
    .innerJoin(t.clients, eq(t.clients.id, t.contracts.clientId))
    .leftJoin(t.users, eq(t.users.id, t.clients.ownerId))
    .where(and(
      isNotNull(t.contracts.endDate), lte(t.contracts.endDate, addDays(now, days)), ne(t.contracts.status, "CANCELADO"),
      inArray(t.clients.status, [...ACTIVE_CLIENT]), eq(t.clients.isDemo, false), opts.ownerId ? eq(t.clients.ownerId, opts.ownerId) : undefined,
    ))
    .orderBy(asc(t.contracts.endDate));
  return rows.map((r) => ({ ...r, endDate: r.endDate!, daysLeft: differenceInCalendarDays(r.endDate!, now) }));
}

function stageOf(daysLeft: number): "30" | "7" | "vencido" | null {
  if (daysLeft < 0) return "vencido";
  if (daysLeft <= 7) return "7";
  if (daysLeft <= 30) return "30";
  return null;
}

/** Idempotente: cada etapa de cada contrato só gera aviso uma vez. Chamado pela rotina diária e ao abrir o dashboard. */
export async function notifyRenewals(): Promise<number> {
  const list = await upcomingRenewals({ days: 30 });
  let sent = 0;
  for (const r of list) {
    const stage = stageOf(r.daysLeft);
    if (!stage) continue;
    if (stage === "vencido" && r.daysLeft < -30) continue; // não avisa contratos vencidos há muito tempo
    const endDay = format(r.endDate, "yyyy-MM-dd");
    const inserted = await db.execute(sql`insert into renewal_alerts (contract_id, stage, end_date) values (${r.contractId}, ${stage}, ${endDay}) on conflict do nothing returning contract_id`);
    if (!inserted.length) continue;
    sent++;
    const quando = stage === "vencido" ? `venceu em ${format(r.endDate, "dd/MM")}` : `vence em ${r.daysLeft} dia${r.daysLeft === 1 ? "" : "s"} (${format(r.endDate, "dd/MM")})`;
    const title = stage === "vencido" ? `Contrato vencido: ${r.clientName}` : `Renovar contrato: ${r.clientName}`;
    const body = `O contrato ${quando}. Hora de conversar sobre renovação ou novos serviços.`;
    const href = `/clientes/${r.clientId}?aba=contrato`;
    const kind = stage === "30" ? "warning" : "danger";
    const managers = await db.select({ id: t.users.id }).from(t.users).where(and(inArray(t.users.role, ["ADMIN", "GESTOR"]), eq(t.users.active, true)));
    await notify([r.ownerId, ...managers.map((m) => m.id)], title, body, href, kind); // sem duplicar quando o responsável também é gestor
    if (stage === "30" || !(await hasRenewalTask(r.clientId))) {
      await db.insert(t.tasks).values({ title: `Renovar contrato — ${r.clientName}`, description: body, dueAt: stage === "vencido" ? new Date() : addDays(r.endDate, -7), clientId: r.clientId, assigneeId: r.ownerId, priority: stage === "30" ? "MEDIA" : "ALTA", source: "renovacao" });
    }
  }
  return sent;
}

async function hasRenewalTask(clientId: string) {
  const [x] = await db.select({ id: t.tasks.id }).from(t.tasks).where(and(eq(t.tasks.clientId, clientId), eq(t.tasks.source, "renovacao"), ne(t.tasks.status, "CONCLUIDA"))).limit(1);
  return !!x;
}

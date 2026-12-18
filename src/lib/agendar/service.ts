import "server-only";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { db, t } from "@/db";
import { listBusy, syncAppointment } from "@/lib/google/calendar";
import { intakeLead } from "@/lib/services/lead-intake";
import { moveLeadToStage } from "@/lib/services/leads";
import { notify, notifyManagers } from "@/lib/notify";
import { emitFlow } from "@/lib/os/hooks";
import { AGENDA_CONFIG, computeSlots, isSlotAvailable, localDate, localTime, type Busy } from "./slots";

/**
 * Página pública /agendar: o contato escolhe um horário livre na agenda do anfitrião (Daniel) e marca a reunião.
 * Horários ocupados = compromissos do CRM do anfitrião + agendamentos confirmados + eventos do Google Agenda (se conectado).
 * Ao confirmar: grava em `agendamentos`, cria/atualiza o lead no Pipeline e cria o compromisso na Agenda
 * (que sincroniza com o Google Agenda e gera o link do Meet). Nenhuma mensagem é enviada ao contato.
 */

/** Anfitrião: usuário com e-mail AGENDAR_HOST_EMAIL; senão o primeiro ADMIN ativo. */
export async function getHost() {
  const email = process.env.AGENDAR_HOST_EMAIL?.trim().toLowerCase();
  const cols = { id: true, name: true, email: true, avatarUrl: true } as const;
  if (email) {
    const u = await db.query.users.findFirst({ where: and(eq(t.users.email, email), eq(t.users.active, true)), columns: cols });
    if (u) return u;
  }
  return (await db.query.users.findFirst({ where: and(eq(t.users.role, "ADMIN"), eq(t.users.active, true), eq(t.users.isDemo, false)), columns: cols, orderBy: [asc(t.users.createdAt)] })) ?? null;
}

async function loadBusy(hostId: string | null, now: Date) {
  const from = new Date(now.getTime() - 86_400_000);
  const to = new Date(now.getTime() + (AGENDA_CONFIG.horizonDays + 2) * 86_400_000);
  const busy: Busy[] = [];
  const bookedPerDay: Record<string, number> = {};

  const booked = await db.select({ startAt: t.agendamentos.startAt, durationMin: t.agendamentos.durationMin }).from(t.agendamentos)
    .where(and(eq(t.agendamentos.status, "CONFIRMADO"), gte(t.agendamentos.startAt, from), lt(t.agendamentos.startAt, to)));
  for (const b of booked) {
    busy.push({ start: b.startAt, end: new Date(b.startAt.getTime() + b.durationMin * 60_000) });
    const d = localDate(b.startAt); bookedPerDay[d] = (bookedPerDay[d] ?? 0) + 1;
  }

  let google: "conectado" | "indisponivel" = "indisponivel";
  if (hostId) {
    const aps = await db.select({ startAt: t.appointments.startAt, durationMin: t.appointments.durationMin }).from(t.appointments)
      .where(and(eq(t.appointments.ownerId, hostId), eq(t.appointments.status, "AGENDADO"), gte(t.appointments.startAt, from), lt(t.appointments.startAt, to)));
    for (const a of aps) busy.push({ start: a.startAt, end: new Date(a.startAt.getTime() + (a.durationMin || 60) * 60_000) });
    const g = await listBusy(hostId, from, to);
    if (g) { busy.push(...g); google = "conectado"; }
  }
  return { busy, bookedPerDay, google };
}

export async function getAvailability(now = new Date()) {
  const host = await getHost();
  const { busy, bookedPerDay, google } = await loadBusy(host?.id ?? null, now);
  return { host, google, days: computeSlots(now, busy, bookedPerDay) };
}

export const bookingSchema = z.object({
  nome: z.string().trim().min(3, "Informe seu nome completo.").max(120),
  whatsapp: z.string().trim().max(40).refine((v) => v.replace(/\D/g, "").length >= 10, "Informe o WhatsApp com DDD."),
  email: z.email("Informe um e-mail válido.").trim().toLowerCase().max(200),
  motivo: z.string().trim().min(3, "Conte em poucas palavras o motivo do contato.").max(1500),
  startAt: z.iso.datetime({ message: "Escolha um horário." }),
});
export type BookingInput = z.input<typeof bookingSchema>;

export class BookingError extends Error {}

export async function book(raw: BookingInput, meta: { origem?: string | null } = {}) {
  const p = bookingSchema.safeParse(raw);
  if (!p.success) throw new BookingError(p.error.issues[0]?.message ?? "Confira os dados.");
  const input = p.data;
  const now = new Date();
  const host = await getHost();
  const { busy, bookedPerDay } = await loadBusy(host?.id ?? null, now);
  if (!isSlotAvailable(input.startAt, now, busy, bookedPerDay)) throw new BookingError("Esse horário acabou de ficar indisponível. Escolha outro, por favor.");

  const startAt = new Date(input.startAt);
  let ag: typeof t.agendamentos.$inferSelect;
  try {
    [ag] = await db.insert(t.agendamentos).values({
      nome: input.nome, whatsapp: input.whatsapp, email: input.email, motivo: input.motivo,
      startAt, durationMin: AGENDA_CONFIG.durationMin, hostUserId: host?.id ?? null, origem: meta.origem ?? null,
    }).returning();
  } catch (e) {
    if (/agendamentos_horario_unico|duplicate key/i.test(String((e as Error).message))) throw new BookingError("Esse horário acabou de ser reservado. Escolha outro, por favor.");
    throw e;
  }

  // Lead no Pipeline + compromisso na Agenda. Falhas aqui não desfazem o agendamento (ele já está salvo).
  let link: string | null = null;
  try {
    const { leadId } = await intakeLead({ name: input.nome, phone: input.whatsapp, email: input.email, message: input.motivo, source: "Agendamento online", campaign: meta.origem ?? null, extra: { "Reunião": `${startAt.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" })} às ${localTime(input.startAt)}` } });
    const type = await db.query.appointmentTypes.findFirst({ where: eq(t.appointmentTypes.isCommercial, true) });
    const [ap] = await db.insert(t.appointments).values({
      title: `Reunião com ${input.nome} (agendada pelo site)`,
      description: `WhatsApp: ${input.whatsapp}\nE-mail: ${input.email}\nMotivo: ${input.motivo}`,
      startAt, durationMin: AGENDA_CONFIG.durationMin, typeId: type?.id ?? null, ownerId: host?.id ?? null, leadId,
    }).returning({ id: t.appointments.id });
    await db.update(t.agendamentos).set({ leadId, appointmentId: ap.id }).where(eq(t.agendamentos.id, ag.id));
    await db.update(t.leads).set({ nextActivityAt: startAt }).where(eq(t.leads.id, leadId));
    if (host) {
      const target = await db.query.pipelineStages.findFirst({ where: eq(t.pipelineStages.name, "Reunião Agendada") });
      const lead = await db.query.leads.findFirst({ where: eq(t.leads.id, leadId), with: { stage: true } });
      if (target && lead && lead.stage.order < target.order) await moveLeadToStage(leadId, target.id, host.id, { note: "agendou pela página /agendar" });
    }
    await syncAppointment(ap.id); // cria o evento no Google Agenda do anfitrião (com Meet), se conectado
    link = (await db.query.appointments.findFirst({ where: eq(t.appointments.id, ap.id), columns: { link: true } }))?.link ?? null;
  } catch (e) {
    console.error("[agendar] pós-agendamento", ag.id, e);
  }

  const when = `${startAt.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza", weekday: "long", day: "2-digit", month: "2-digit" })} às ${localTime(input.startAt)}`;
  const title = `Nova reunião agendada: ${input.nome}`;
  const body = `${when} · ${input.whatsapp} · ${input.motivo.slice(0, 120)}`;
  if (host) await notify([host.id], title, body, "/agenda", "success");
  else await notifyManagers(title, body, "/agenda", "success");
  await emitFlow({ type: "agendamento.criado", agendamentoId: ag.id });

  return { id: ag.id, startAt: startAt.toISOString(), when, link };
}

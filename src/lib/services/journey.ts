import { addDays, startOfDay } from "date-fns";
import { and, eq } from "drizzle-orm";
import { db, t } from "@/db";
import type { JourneyKey } from "@/db/schema";
import { getSetting } from "@/lib/bootstrap";
import { parseLocalDateTime, toLocalIso } from "@/lib/tz";

export const JOURNEY_STEPS: { key: JourneyKey; label: string; short: string; recurring?: boolean; description: string }[] = [
  { key: "GRUPO_CRIADO", label: "Grupo criado", short: "Grupo", description: "Criação do grupo de WhatsApp com o cliente" },
  { key: "CONTRATO", label: "Contrato", short: "Contrato", description: "Envio e assinatura do contrato" },
  { key: "FORMULARIO", label: "Formulário", short: "Formulário", description: "Formulário estratégico enviado e preenchido" },
  { key: "ONBOARDING", label: "Onboarding", short: "Onboarding", description: "Reunião de alinhamento, objetivos, metas e plano de ação" },
  { key: "REUNIOES_SEMANAIS", label: "Reuniões semanais", short: "Reuniões", recurring: true, description: "Atividade recorrente durante toda a execução do contrato" },
  { key: "RELATORIOS", label: "Relatórios", short: "Relatórios", recurring: true, description: "Entrega recorrente de relatórios de resultados" },
];
export const stepLabel = (k: JourneyKey) => JOURNEY_STEPS.find((s) => s.key === k)?.label ?? k;

/** Cria a jornada completa para um cliente novo (idempotente). */
export async function createJourneyForClient(clientId: string, ownerId?: string | null, closedAt = new Date()) {
  const cfg = await getSetting<{ stepDays: Record<string, number> }>("journey", { stepDays: { GRUPO_CRIADO: 1, CONTRATO: 3, FORMULARIO: 7, ONBOARDING: 10 } });
  const existing = await db.select({ key: t.journeySteps.key }).from(t.journeySteps).where(eq(t.journeySteps.clientId, clientId));
  const have = new Set(existing.map((e) => e.key));
  const rows = JOURNEY_STEPS.filter((s) => !have.has(s.key)).map((s, i) => ({
    clientId, key: s.key, order: i + 1, recurring: !!s.recurring, ownerId: ownerId ?? null,
    dueAt: s.recurring ? null : addDays(startOfDay(closedAt), cfg.stepDays[s.key] ?? 7),
    status: "PENDENTE" as const,
  }));
  if (rows.length) await db.insert(t.journeySteps).values(rows);
}

/** Percentual de conclusão: etapas fixas concluídas + etapas recorrentes "em andamento/concluído" contam. */
export function journeyProgress(steps: { key: JourneyKey; status: string; recurring: boolean }[]) {
  if (!steps.length) return 0;
  const done = steps.filter((s) => (s.recurring ? s.status !== "PENDENTE" : s.status === "CONCLUIDO")).length;
  return Math.round((done / steps.length) * 100);
}

export function isStepLate(step: { status: string; dueAt: Date | null; recurring: boolean }, now = new Date()) {
  return !step.recurring && step.status !== "CONCLUIDO" && !!step.dueAt && step.dueAt < now;
}

export async function setStepStatus(clientId: string, key: JourneyKey, status: "PENDENTE" | "EM_ANDAMENTO" | "CONCLUIDO", patch: { notes?: string | null; data?: Record<string, unknown>; ownerId?: string | null } = {}) {
  await db.update(t.journeySteps).set({ status, completedAt: status === "CONCLUIDO" ? new Date() : null, ...patch }).where(and(eq(t.journeySteps.clientId, clientId), eq(t.journeySteps.key, key)));
}

/** Gera o calendário de reuniões semanais (próximas N semanas) para um cliente. */
export function weeklyDates(from: Date, weekday: number, hour: number, weeks: number) {
  // calcula no fuso da operação (APP_TZ), não no fuso do servidor
  const [y, m, d] = toLocalIso(from).slice(0, 10).split("-").map(Number);
  const day0 = new Date(Date.UTC(y, m - 1, d)); // "dia de parede" como data UTC pura
  const first = new Date(day0); first.setUTCDate(day0.getUTCDate() + ((weekday - day0.getUTCDay() + 7) % 7));
  const at = (base: Date, addW: number) => { const x = new Date(base); x.setUTCDate(base.getUTCDate() + addW * 7); return parseLocalDateTime(`${x.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`); };
  const offset = at(first, 0) < from ? 1 : 0;
  return Array.from({ length: weeks }, (_, i) => at(first, i + offset));
}

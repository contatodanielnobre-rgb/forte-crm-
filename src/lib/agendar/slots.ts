/**
 * Regras de horários da página pública /agendar (funções puras, sem banco — testadas em tests/agendar-slots.test.ts).
 * Fuso: America/Fortaleza (UTC−3 o ano todo, sem horário de verão).
 */

export const AGENDA_CONFIG = {
  durationMin: 60,            // duração da reunião
  // janelas de atendimento (hora local, [início, fim) em minutos desde 00:00)
  windows: [[10 * 60, 13 * 60], [14 * 60, 19 * 60]] as [number, number][],
  weekdays: [1, 2, 3, 4, 5],  // seg a sex (0 = domingo)
  minNoticeMin: 3 * 60,       // antecedência mínima
  horizonDays: 14,            // até quantos dias à frente
  maxPerDay: 3,               // capacidade de reuniões de venda por dia
  bufferMin: 0,               // folga entre compromissos
};
export type AgendaConfig = typeof AGENDA_CONFIG;

const OFFSET_MIN = -180; // UTC−3
const DAY = 86_400_000;

/** Data local (AAAA-MM-DD) de um instante. */
export function localDate(d: Date) { return new Date(d.getTime() + OFFSET_MIN * 60_000).toISOString().slice(0, 10); }
/** Instante UTC de uma data local + minutos desde a meia-noite local. */
export function localToUtc(date: string, minutes: number) { return new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - OFFSET_MIN) * 60_000); }

export type Busy = { start: Date; end: Date };
export type DaySlots = { date: string; weekday: number; slots: string[] /* ISO UTC */ };

/** Dias úteis dentro do horizonte com os horários livres de cada um (dias sem horário ficam de fora). */
export function computeSlots(now: Date, busy: Busy[], bookedPerDay: Record<string, number> = {}, cfg: AgendaConfig = AGENDA_CONFIG): DaySlots[] {
  const earliest = now.getTime() + cfg.minNoticeMin * 60_000;
  const dur = cfg.durationMin * 60_000, buf = cfg.bufferMin * 60_000;
  const today = localDate(now);
  const out: DaySlots[] = [];
  for (let i = 0; i <= cfg.horizonDays; i++) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (!cfg.weekdays.includes(weekday)) continue;
    if ((bookedPerDay[date] ?? 0) >= cfg.maxPerDay) continue;
    const slots: string[] = [];
    for (const [ws, we] of cfg.windows) {
      for (let m = ws; m + cfg.durationMin <= we; m += cfg.durationMin) {
        const s = localToUtc(date, m).getTime(), e = s + dur;
        if (s < earliest) continue;
        if (busy.some((b) => s < b.end.getTime() + buf && b.start.getTime() - buf < e)) continue;
        slots.push(new Date(s).toISOString());
      }
    }
    if (slots.length) out.push({ date, weekday, slots });
  }
  return out;
}

/** O horário pedido continua livre e dentro das regras? */
export function isSlotAvailable(startIso: string, now: Date, busy: Busy[], bookedPerDay: Record<string, number> = {}, cfg: AgendaConfig = AGENDA_CONFIG) {
  return computeSlots(now, busy, bookedPerDay, cfg).some((d) => d.slots.includes(new Date(startIso).toISOString()));
}

/** "09:30" no horário local. */
export function localTime(iso: string) { const m = ((Date.parse(iso) / 60_000 + OFFSET_MIN) % 1440 + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }

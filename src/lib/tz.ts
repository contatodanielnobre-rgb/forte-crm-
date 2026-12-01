// Datas digitadas nos formulários ("2026-12-01T15:00" do <input type="datetime-local"> ou "2026-12-01")
// não têm fuso. Interpretamos sempre no fuso da operação (APP_TZ), independente do fuso do servidor
// (na Vercel o processo roda em UTC, e new Date("2026-12-01T15:00") virava 12:00 em Natal).

export const APP_TZ = process.env.APP_TZ || "America/Fortaleza";

/** Diferença (ms) entre o horário de parede no fuso `tz` e o UTC, no instante `d`. */
function tzOffsetMs(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return wall - (d.getTime() - d.getMilliseconds());
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** Converte "AAAA-MM-DD[THH:mm[:ss]]" (horário de parede em `tz`) para o instante correto. Strings com fuso (Z ou ±hh:mm) passam direto. */
export function parseLocalDateTime(value: string, tz = APP_TZ): Date {
  const v = value.trim();
  const m = LOCAL.exec(v);
  if (!m) return new Date(v);
  const [, y, mo, d, h = "00", mi = "00", s = "00"] = m;
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  // duas passadas para acertar perto de mudanças de horário de verão
  let ts = asUtc - tzOffsetMs(new Date(asUtc), tz);
  ts = asUtc - tzOffsetMs(new Date(ts), tz);
  return new Date(ts);
}

/** Instante → "AAAA-MM-DDTHH:mm:ss" no fuso `tz` (para APIs que recebem horário de parede + timeZone). */
export function toLocalIso(d: Date, tz = APP_TZ) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}

import { z } from "zod";

/**
 * Converte o valor de um <input type="datetime-local"> ("2026-12-18T10:36") para Date no fuso do app.
 * Sem isso, o servidor (Vercel, em UTC) lia o horário como UTC e o compromisso ficava 3h adiantado.
 * Valores com fuso explícito ou só data seguem como antes.
 */
const APP_TZ = process.env.APP_TZ || "America/Fortaleza";
export function parseLocalDateTime(v: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim());
  if (!m) return new Date(v);
  const [y, mo, d, h, mi, se] = m.slice(1).map((x) => Number(x ?? 0));
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, se || 0);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: APP_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(asUtc)).map((x) => [x.type, x.value]));
  const tzAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return new Date(asUtc - (tzAsUtc - asUtc));
}
/** Helpers para campos opcionais vindos de FormData ("" → null). */
export const optStr = z.string().trim().optional().nullable().transform((v) => (v ? v : null));
export const optEmail = z.union([z.literal(""), z.email("E-mail inválido")]).optional().nullable().transform((v) => (v ? v : null));
export const optDate = z.string().optional().nullable().transform((v) => (v ? parseLocalDateTime(v) : null));
export const reqDate = z.string().min(1, "Informe a data").transform((v) => parseLocalDateTime(v));
export const money = z.union([z.string(), z.number()]).optional().nullable().transform((v) => { const n = typeof v === "number" ? v : Number(String(v ?? "0").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0; });
export const intField = (def: number) => z.union([z.string(), z.number()]).optional().nullable().transform((v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : def; });
export const fd = (f: FormData) => Object.fromEntries(f.entries()) as Record<string, string>;

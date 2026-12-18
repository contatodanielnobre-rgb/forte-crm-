/** Regras de horários da página pública /agendar (funções puras). */
import { describe, it, expect } from "vitest";
import { computeSlots, isSlotAvailable, localTime, localToUtc, AGENDA_CONFIG } from "@/lib/agendar/slots";

// segunda-feira, 21/12/2026, 08:00 em Natal (11:00 UTC)
const now = new Date("2026-12-21T11:00:00Z");

describe("agendar — horários", () => {
  it("oferece só dias úteis, nas janelas da manhã e da tarde, respeitando a antecedência", () => {
    const days = computeSlots(now, []);
    expect(days.every((d) => d.weekday >= 1 && d.weekday <= 5)).toBe(true);
    const monday = days[0];
    expect(monday.date).toBe("2026-12-21");
    const times = monday.slots.map(localTime);
    // antecedência de 3h: a partir das 11:00
    expect(times[0]).toBe("11:00");
    expect(times).toContain("12:00");
    expect(times).not.toContain("13:00");
    expect(times).toContain("14:00");
    expect(times.at(-1)).toBe("18:00");
    expect(times).not.toContain("11:30");
    expect(days[1].slots.map(localTime).slice(0, 2)).toEqual(["10:00", "11:00"]);
  });

  it("bloqueia horários que colidem com compromissos", () => {
    const busy = [{ start: localToUtc("2026-12-22", 10 * 60 + 15), end: localToUtc("2026-12-22", 11 * 60) }];
    const tue = computeSlots(now, busy).find((d) => d.date === "2026-12-22")!;
    const times = tue.slots.map(localTime);
    expect(times).not.toContain("10:00");
    expect(times).toContain("11:00");
  });

  it("fecha o dia quando atinge o limite de reuniões", () => {
    const days = computeSlots(now, [], { "2026-12-22": AGENDA_CONFIG.maxPerDay });
    expect(days.find((d) => d.date === "2026-12-22")).toBeUndefined();
  });

  it("valida o horário escolhido", () => {
    expect(isSlotAvailable(localToUtc("2026-12-22", 10 * 60).toISOString(), now, [])).toBe(true);
    expect(isSlotAvailable(localToUtc("2026-12-22", 10 * 60 + 30).toISOString(), now, [])).toBe(false); // fora da grade
    expect(isSlotAvailable(localToUtc("2026-12-26", 10 * 60).toISOString(), now, [])).toBe(false); // sábado
    expect(isSlotAvailable(localToUtc("2026-12-21", 10 * 60).toISOString(), now, [])).toBe(false); // em cima da hora
  });
});

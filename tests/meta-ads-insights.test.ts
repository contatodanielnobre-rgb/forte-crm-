import { describe, it, expect } from "vitest";
import { actionValue, buildInsights, cpr, delta, pickResultKind, ranges, EMPTY, type CampaignRow } from "@/lib/meta-ads/insights";

const row = (over: Partial<CampaignRow>): CampaignRow => ({ id: "1", name: "Campanha", status: "ACTIVE", objective: null, kind: "message", current: { ...EMPTY }, previous: { ...EMPTY }, ...over });

describe("Tráfego Pago — regras", () => {
  it("campanha de vendas com destino WhatsApp conta conversas, não cliques", () => {
    const actions = [{ action_type: "link_click", value: "146" }, { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "24" }];
    expect(pickResultKind("OUTCOME_SALES", actions)).toBe("message");
    expect(actionValue(actions, "message")).toBe(24);
  });
  it("cadastros sobrepostos não são somados", () => {
    const actions = [{ action_type: "lead", value: "10" }, { action_type: "onsite_conversion.lead_grouped", value: "10" }];
    expect(pickResultKind("OUTCOME_LEADS", actions)).toBe("lead");
    expect(actionValue(actions, "lead")).toBe(10);
  });
  it("sem dados usa o resultado do objetivo", () => {
    expect(pickResultKind("LEAD_GENERATION")).toBe("lead");
    expect(pickResultKind(undefined)).toBe("click");
  });
  it("custo por resultado e variação", () => {
    expect(cpr({ ...EMPTY, spend: 182.29, results: 24 })).toBeCloseTo(7.6, 2);
    expect(cpr({ ...EMPTY, spend: 50 })).toBeNull();
    expect(delta(12, 10)).toBeCloseTo(20);
    expect(delta(5, 0)).toBeNull();
  });
  it("alerta campanha ativa sem entrega e custo subindo", () => {
    const out = buildInsights([
      row({ name: "Parada", current: { ...EMPTY } }),
      row({ name: "Cara", current: { ...EMPTY, spend: 200, results: 10, impressions: 10000, clicks: 200 }, previous: { ...EMPTY, spend: 150, results: 15, impressions: 9000, clicks: 180 } }),
    ]);
    expect(out[0]).toMatchObject({ tone: "red", campaign: "Parada" });
    expect(out.some((i) => i.campaign === "Cara" && i.tone === "amber" && i.title.includes("subiu"))).toBe(true);
  });
  it("pausada sem gasto não gera alerta", () => {
    expect(buildInsights([row({ status: "PAUSED" })])).toEqual([]);
  });
  it("períodos completos até ontem no fuso de Fortaleza", () => {
    const r = ranges(7, new Date("2026-12-16T18:00:00Z"));
    expect(r.current).toEqual({ since: "2026-12-09", until: "2026-12-15" });
    expect(r.previous).toEqual({ since: "2026-12-02", until: "2026-12-08" });
    // 01:00 em UTC ainda é dia 15 em Fortaleza
    expect(ranges(7, new Date("2026-12-16T01:00:00Z")).current.until).toBe("2026-12-14");
  });
});

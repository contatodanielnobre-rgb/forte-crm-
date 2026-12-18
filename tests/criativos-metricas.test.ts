import { describe, it, expect } from "vitest";
import { creativeMetrics, totals } from "@/lib/ads/creatives";

describe("métricas dos criativos", () => {
  it("calcula CTR, CPC, CPM, CPL, CPA e ROAS", () => {
    const m = creativeMetrics({ spend: "200", impressions: 10000, clicks: 250, leads: 20, conversions: 4, revenue: "1000" });
    expect(m.ctr).toBeCloseTo(2.5);
    expect(m.cpc).toBeCloseTo(0.8);
    expect(m.cpm).toBeCloseTo(20);
    expect(m.cpl).toBeCloseTo(10);
    expect(m.cpa).toBeCloseTo(50);
    expect(m.roas).toBeCloseTo(5);
  });
  it("sem base para dividir devolve null (sem registro), nunca inventa", () => {
    const m = creativeMetrics({ spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, revenue: 0 });
    expect([m.ctr, m.cpc, m.cpm, m.cpl, m.cpa, m.roas]).toEqual([null, null, null, null, null, null]);
  });
  it("totais somam e recalculam as taxas sobre a soma", () => {
    const t = totals([
      { spend: "100", impressions: 5000, clicks: 100, leads: 10, conversions: 1, revenue: 0 },
      { spend: 50, impressions: 5000, clicks: 50, leads: 0, conversions: 0, revenue: "300" },
    ]);
    expect(t.spend).toBe(150);
    expect(t.leads).toBe(10);
    expect(t.cpl).toBeCloseTo(15);
    expect(t.ctr).toBeCloseTo(1.5);
    expect(t.roas).toBeCloseTo(2);
  });
});

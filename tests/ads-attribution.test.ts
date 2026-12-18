import { describe, it, expect } from "vitest";
import { crmInsights, funnel, matchCampaign, parseAttribution, roas, roi, salesByCampaign, type AttributedLead } from "@/lib/ads/attribution";

const lead = (over: Partial<AttributedLead>): AttributedLead => ({
  campaignId: null, utmCampaign: null, platform: "meta", enteredAt: new Date("2026-12-01T12:00:00Z"),
  firstContactAt: null, wonAt: null, lostAt: null, advanced: false, value: 0, ...over,
});
const campaigns = [{ id: "120210000000001", name: "Black Friday — Academias" }, { id: "120210000000002", name: "Remarketing 30d" }];

describe("Tráfego + CRM — atribuição", () => {
  it("lê UTMs e fbclid e identifica a Meta", () => {
    const a = parseAttribution({ utm_source: "facebook", utm_campaign: "Remarketing 30d", fbclid: "IwAR123" });
    expect(a?.platform).toBe("meta");
    expect(a?.utmCampaign).toBe("Remarketing 30d");
    expect(a?.clickId).toBe("IwAR123");
  });
  it("lê os IDs do Meta Lead Ads e ignora IDs inválidos", () => {
    const a = parseAttribution({ campaign_id: "120210000000001", ad_id: "abc", leadgen_id: "9" });
    expect(a?.campaignId).toBe("120210000000001");
    expect(a?.adId).toBeNull();
    expect(a?.platform).toBe("meta");
  });
  it("gclid é Google", () => {
    expect(parseAttribution({ gclid: "Cj0KCQ" })?.platform).toBe("google");
  });
  it("sem dados de anúncio não há atribuição", () => {
    expect(parseAttribution({ nome: "Ana", telefone: "84999999999" })).toBeNull();
  });
  it("liga pelo ID e, sem ID, pelo nome da campanha (sem acento e caixa)", () => {
    expect(matchCampaign({ campaignId: "120210000000002", utmCampaign: null }, campaigns)).toBe("120210000000002");
    expect(matchCampaign({ campaignId: null, utmCampaign: "black friday - academias" }, campaigns)).toBe("120210000000001");
    expect(matchCampaign({ campaignId: null, utmCampaign: "outra" }, campaigns)).toBeNull();
  });
  it("funil e vendas por campanha", () => {
    const rows = [
      lead({ campaignId: "120210000000001", firstContactAt: new Date("2026-12-01T12:10:00Z"), advanced: true, wonAt: new Date("2026-12-05T12:00:00Z"), value: 1500 }),
      lead({ campaignId: "120210000000001", firstContactAt: new Date("2026-12-01T12:30:00Z"), lostAt: new Date("2026-12-03T12:00:00Z") }),
      lead({ utmCampaign: "Remarketing 30d" }),
    ];
    const f = funnel(rows);
    expect(f).toMatchObject({ received: 3, attended: 2, unattended: 1, advanced: 1, won: 1, lost: 1, revenue: 1500 });
    expect(f.avgFirstContactMin).toBe(20);
    const s = salesByCampaign(rows, campaigns);
    expect(s.get("120210000000001")).toEqual({ leads: 2, won: 1, revenue: 1500 });
    expect(s.get("120210000000002")).toEqual({ leads: 1, won: 0, revenue: 0 });
  });
  it("ROAS/ROI e alertas de leads sem venda e de escala", () => {
    expect(roas(1500, 300)).toBe(5);
    expect(roi(1500, 300)).toBe(4);
    expect(roas(0, 300)).toBeNull();
    const sales = new Map([["a", { leads: 12, won: 0, revenue: 0 }], ["b", { leads: 5, won: 2, revenue: 3000 }]]);
    const out = crmInsights([{ id: "a", name: "A", spend: 400 }, { id: "b", name: "B", spend: 500 }], sales);
    expect(out.map((i) => i.tone)).toEqual(["amber", "green"]);
  });
});

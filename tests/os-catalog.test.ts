import { describe, it, expect } from "vitest";
import { AGENTS, DEPARTMENTS, DATA_SCOPES, OS_TOOLS, CRITICAL_ACTIONS } from "@/lib/os/catalog";

describe("catálogo do Forte OS", () => {
  it("tem os 13 departamentos do briefing, com chaves únicas", () => {
    expect(DEPARTMENTS).toHaveLength(13);
    expect(new Set(DEPARTMENTS.map((d) => d.key)).size).toBe(13);
  });
  it("tem um agente por departamento, com as 13 informações da ficha preenchidas", () => {
    expect(AGENTS).toHaveLength(13);
    expect(new Set(AGENTS.map((a) => a.department))).toEqual(new Set(DEPARTMENTS.map((d) => d.key)));
    for (const a of AGENTS) {
      for (const f of ["name", "roleTitle", "department", "objective", "instructions", "deliveryFormat", "protocol"] as const) expect(a[f], `${a.key}.${f}`).toBeTruthy();
      for (const f of ["responsibilities", "tools", "dataScopes", "limits", "qualityCriteria", "kpis"] as const) expect(a[f].length, `${a.key}.${f}`).toBeGreaterThan(0);
    }
  });
  it("só autoriza ferramentas e escopos que existem", () => {
    for (const a of AGENTS) {
      for (const t of a.tools) expect(OS_TOOLS, `${a.key} → ${t}`).toHaveProperty(t);
      for (const sc of a.dataScopes) expect(DATA_SCOPES, `${a.key} → ${sc}`).toHaveProperty(sc);
    }
    for (const d of DEPARTMENTS) for (const sc of d.dataScopes) expect(DATA_SCOPES).toHaveProperty(sc);
  });
  it("cada ferramenta do agente cabe no escopo de dados dele e do departamento", () => {
    for (const a of AGENTS) {
      const dept = DEPARTMENTS.find((d) => d.key === a.department)!;
      for (const sc of a.dataScopes) expect(dept.dataScopes, `${a.key} escopo ${sc} fora do departamento`).toContain(sc);
      for (const t of a.tools) {
        const scope = (OS_TOOLS[t] as { scope?: string }).scope;
        if (scope) expect(a.dataScopes, `${a.key} usa ${t} sem escopo ${scope}`).toContain(scope);
      }
    }
  });
  it("ferramentas críticas apontam para ações que exigem aprovação", () => {
    for (const [k, t] of Object.entries(OS_TOOLS)) {
      const def = t as { access: string; critical?: string };
      if (def.access === "critica") expect(CRITICAL_ACTIONS, k).toHaveProperty(def.critical!);
      else expect(def.critical, k).toBeUndefined();
    }
  });
  it("dados financeiros dos clientes ficam só com Financeiro e CEO", () => {
    const withFinance = DEPARTMENTS.filter((d) => d.dataScopes.includes("clientes.financeiro")).map((d) => d.key).sort();
    expect(withFinance).toEqual(["ceo", "financeiro"]);
    const agents = AGENTS.filter((a) => a.dataScopes.includes("clientes.financeiro")).map((a) => a.key);
    expect(agents).toEqual(["financeiro"]);
  });
  it("nenhum agente de produção (copy, design, vídeo) lê dados comerciais ou financeiros", () => {
    for (const k of ["copywriter", "designer", "editor_video"]) {
      const a = AGENTS.find((x) => x.key === k)!;
      expect(a.dataScopes.some((sc) => sc.startsWith("comercial.") || sc.includes("financeiro"))).toBe(false);
    }
  });
});

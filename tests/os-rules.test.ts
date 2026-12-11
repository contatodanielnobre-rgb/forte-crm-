import { describe, it, expect } from "vitest";
import { canTransitionRequest, isValidEvidence, assertCanComplete, wouldCreateCycle, checkAgentTool, assertApprovalExecutable, assertWithinBudget, costUsd, canDecideApproval } from "@/lib/os/rules";

describe("regras do Forte OS", () => {
  it("demanda segue o fluxo e não reabre depois de concluída", () => {
    expect(canTransitionRequest("NOVA", "EM_EXECUCAO")).toBe(true);
    expect(canTransitionRequest("EM_EXECUCAO", "AGUARDANDO_APROVACAO")).toBe(true);
    expect(canTransitionRequest("CONCLUIDA", "EM_EXECUCAO")).toBe(false);
    expect(canTransitionRequest("CANCELADA", "NOVA")).toBe(false);
  });
  it("evidência precisa de tipo e referência", () => {
    expect(isValidEvidence([])).toBe(false);
    expect(isValidEvidence([{ type: "link", ref: "  " }])).toBe(false);
    expect(isValidEvidence([{ type: "foto", ref: "x" }])).toBe(false);
    expect(isValidEvidence([{ type: "link", ref: "https://exemplo.com/peca" }])).toBe(true);
  });
  it("não conclui sem evidência nem com dependência aberta", () => {
    expect(() => assertCanComplete({ requiresEvidence: true, evidence: null }, [])).toThrow(/evidência/);
    expect(() => assertCanComplete({ requiresEvidence: false, evidence: null }, ["PENDENTE"])).toThrow(/anteriores/);
    expect(() => assertCanComplete({ requiresEvidence: true, evidence: [{ type: "texto", ref: "roteiro v1" }] }, ["CONCLUIDA"])).not.toThrow();
  });
  it("detecta ciclos entre tarefas", () => {
    const edges: [string, string][] = [["b", "a"], ["c", "b"]]; // c depende de b, b depende de a
    expect(wouldCreateCycle(edges, "a", "c")).toBe(true);
    expect(wouldCreateCycle(edges, "d", "c")).toBe(false);
    expect(wouldCreateCycle(edges, "a", "a")).toBe(true);
  });
  it("agente só usa ferramenta autorizada, no escopo, e estando ativo", () => {
    const ag = { key: "copywriter", status: "ATIVO" as const, tools: ["conteudo.salvar_rascunho", "publicar_post.solicitar"], dataScopes: ["clientes.conteudo"] };
    expect(checkAgentTool(ag, "conteudo.salvar_rascunho")).toEqual({ ok: true, needsApproval: null });
    expect(checkAgentTool(ag, "publicar_post.solicitar")).toEqual({ ok: true, needsApproval: "PUBLICAR_POST" });
    expect(checkAgentTool(ag, "financeiro.agencia.ler").ok).toBe(false);
    expect(checkAgentTool({ ...ag, status: "INATIVO" }, "conteudo.salvar_rascunho").ok).toBe(false);
    expect(checkAgentTool({ ...ag, dataScopes: [] }, "conteudo.salvar_rascunho").ok).toBe(false);
  });
  it("ação crítica só executa aprovada e dentro da validade", () => {
    expect(() => assertApprovalExecutable("PENDENTE", null)).toThrow();
    expect(() => assertApprovalExecutable("REJEITADA", null)).toThrow();
    expect(() => assertApprovalExecutable("APROVADA", new Date("2020-01-01"))).toThrow(/expirou/);
    expect(() => assertApprovalExecutable("APROVADA", null)).not.toThrow();
  });
  it("só o CEO (ADMIN) decide", () => {
    expect(canDecideApproval("ADMIN")).toBe(true);
    expect(canDecideApproval("GESTOR")).toBe(false);
  });
  it("teto de gasto e custo por modelo", () => {
    expect(() => assertWithinBudget(0, 0)).toThrow(/orçamento/);
    expect(() => assertWithinBudget(2, 2)).toThrow(/Teto/);
    expect(() => assertWithinBudget(1.99, 2)).not.toThrow();
    expect(costUsd("claude-sonnet-5-5", 1_000_000, 100_000)).toBeCloseTo(3);
    expect(() => costUsd("modelo-x", 1, 1)).toThrow();
  });
});

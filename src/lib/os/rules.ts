/** FORTE OS — regras de negócio puras (sem banco), cobertas por testes em tests/os-rules.test.ts. */
import { OS_TOOLS, CRITICAL_ACTIONS, DATA_SCOPES, type CriticalAction, type OsToolKey } from "./catalog";

export type RequestStatus = "NOVA" | "TRIAGEM" | "EM_EXECUCAO" | "AGUARDANDO_APROVACAO" | "CONCLUIDA" | "CANCELADA";
export type TaskStatus = "PENDENTE" | "EM_ANDAMENTO" | "CONCLUIDA";
export type ApprovalStatus = "PENDENTE" | "APROVADA" | "REJEITADA" | "EXPIRADA" | "EXECUTADA";
export type Evidence = { type: "arquivo" | "link" | "registro" | "texto"; ref: string; note?: string };

export class OsRuleError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = "OsRuleError"; }
}

const REQUEST_FLOW: Record<RequestStatus, RequestStatus[]> = {
  NOVA: ["TRIAGEM", "EM_EXECUCAO", "CANCELADA"],
  TRIAGEM: ["EM_EXECUCAO", "CANCELADA"],
  EM_EXECUCAO: ["AGUARDANDO_APROVACAO", "CONCLUIDA", "CANCELADA"],
  AGUARDANDO_APROVACAO: ["EM_EXECUCAO", "CONCLUIDA", "CANCELADA"],
  CONCLUIDA: [],
  CANCELADA: [],
};
export function canTransitionRequest(from: RequestStatus, to: RequestStatus) { return REQUEST_FLOW[from].includes(to); }
export function assertRequestTransition(from: RequestStatus, to: RequestStatus) {
  if (!canTransitionRequest(from, to)) throw new OsRuleError("TRANSICAO_INVALIDA", `A demanda não pode passar de ${from} para ${to}.`);
}

/** Evidência válida: ao menos um item com tipo conhecido e referência não vazia. */
export function isValidEvidence(ev: unknown): ev is Evidence[] {
  if (!Array.isArray(ev) || ev.length === 0) return false;
  return ev.every((e) => e && typeof e === "object" && ["arquivo", "link", "registro", "texto"].includes((e as Evidence).type) && typeof (e as Evidence).ref === "string" && (e as Evidence).ref.trim().length > 0);
}

/** Uma tarefa só começa quando todas as dependências estão concluídas. */
export function dependenciesSatisfied(depStatuses: TaskStatus[]) { return depStatuses.every((s) => s === "CONCLUIDA"); }

/** Conclusão: dependências concluídas e, se a tarefa exige, evidência válida. */
export function assertCanComplete(task: { requiresEvidence: boolean; evidence: unknown }, depStatuses: TaskStatus[]) {
  if (!dependenciesSatisfied(depStatuses)) throw new OsRuleError("DEPENDENCIA_PENDENTE", "Há tarefas anteriores ainda não concluídas.");
  if (task.requiresEvidence && !isValidEvidence(task.evidence)) throw new OsRuleError("SEM_EVIDENCIA", "Esta tarefa só pode ser concluída com evidência de entrega (arquivo, link, registro ou texto entregue).");
}

/** Detecta ciclo ao adicionar a aresta task → dependsOn (edges: [task, dependsOn]). */
export function wouldCreateCycle(edges: [string, string][], task: string, dependsOn: string) {
  if (task === dependsOn) return true;
  const next = new Map<string, string[]>();
  for (const [a, b] of edges) next.set(a, [...(next.get(a) ?? []), b]);
  // existe caminho dependsOn → ... → task?
  const stack = [dependsOn]; const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === task) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(next.get(cur) ?? []));
  }
  return false;
}

export type AgentLike = { key: string; status: "INATIVO" | "ATIVO" | "PAUSADO"; tools: string[]; dataScopes: string[] };

/** O agente pode usar a ferramenta? Ferramenta crítica = só gera pedido de aprovação. */
export function checkAgentTool(agent: AgentLike, tool: string): { ok: true; needsApproval: CriticalAction | null } | { ok: false; reason: string } {
  if (agent.status !== "ATIVO") return { ok: false, reason: `Agente ${agent.key} está ${agent.status}.` };
  if (!(tool in OS_TOOLS)) return { ok: false, reason: `Ferramenta desconhecida: ${tool}.` };
  if (!agent.tools.includes(tool)) return { ok: false, reason: `Ferramenta ${tool} não autorizada para ${agent.key}.` };
  const def = OS_TOOLS[tool as OsToolKey] as { scope?: string; critical?: CriticalAction };
  if (def.scope && !agent.dataScopes.includes(def.scope)) return { ok: false, reason: `Escopo ${def.scope} fora do acesso de ${agent.key}.` };
  return { ok: true, needsApproval: def.critical ?? null };
}

export function isCriticalAction(type: string): type is CriticalAction { return type in CRITICAL_ACTIONS; }
export function isDataScope(s: string) { return s in DATA_SCOPES; }

/** Quem decide ações críticas: só o CEO (perfil ADMIN). */
export function canDecideApproval(role: string) { return role === "ADMIN"; }

export function assertApprovalExecutable(status: ApprovalStatus, expiresAt: Date | null, now = new Date()) {
  if (status !== "APROVADA") throw new OsRuleError("SEM_APROVACAO", "Ação crítica sem aprovação do CEO.");
  if (expiresAt && expiresAt < now) throw new OsRuleError("APROVACAO_EXPIRADA", "A aprovação expirou.");
}

/** Controle de gasto: bloqueia nova execução se o gasto do dia já atingiu o teto do agente. Teto 0 = agente sem IA. */
export function assertWithinBudget(spentTodayUsd: number, dailyBudgetUsd: number) {
  if (dailyBudgetUsd <= 0) throw new OsRuleError("SEM_ORCAMENTO", "Este agente não tem orçamento de IA definido.");
  if (spentTodayUsd >= dailyBudgetUsd) throw new OsRuleError("ORCAMENTO_ESGOTADO", `Teto diário de US$ ${dailyBudgetUsd.toFixed(2)} atingido.`);
}

/** Preço por milhão de tokens (US$), tabela oficial de nov/2026. Usado para registrar custo de cada execução. */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};
export function costUsd(model: string, inputTokens: number, outputTokens: number) {
  const p = MODEL_PRICES[model];
  if (!p) throw new OsRuleError("MODELO_SEM_PRECO", `Modelo sem preço cadastrado: ${model}.`);
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

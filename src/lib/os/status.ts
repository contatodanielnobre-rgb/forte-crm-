/**
 * Status de cada agente/profissional, calculado SÓ a partir de registros reais do CRM
 * (tarefas, execuções, aprovações e falhas). Nada de status fictício ou de animação.
 */
export const AGENT_STATUS = {
  TRABALHANDO: "Trabalhando",
  AGUARDANDO: "Aguardando informação",
  BLOQUEADO: "Bloqueado",
  DISPONIVEL: "Disponível",
  CONCLUIDO: "Concluído",
  INATIVO: "Inativo",
} as const;
export type AgentStatusKey = keyof typeof AGENT_STATUS;

export type AgentStats = {
  /** status do cadastro (os_agents.status): INATIVO/PAUSADO desligam o agente */
  osStatus: "ATIVO" | "INATIVO" | "PAUSADO";
  kind: "IA" | "HUMANO";
  open: number;          // tarefas não concluídas
  inProgress: number;    // tarefas EM_ANDAMENTO
  overdue: number;       // não concluídas com prazo vencido
  doneToday: number;     // concluídas nas últimas 24 h
  waiting: number;       // aguardando decisão/informação humana (aprovações pendentes, rascunhos para o CEO aprovar)
  blocked: number;       // tarefas presas por dependência não concluída
  failures24h: number;   // execuções/fluxos com falha nas últimas 24 h
  running: number;       // execuções em andamento agora (os_agent_runs EXECUTANDO)
  lastActivityAt: string | null;
};

/** Janela em que uma atividade registrada conta como "trabalhando agora". */
export const WORKING_WINDOW_MS = 15 * 60_000;

export function agentStatus(st: AgentStats, now = Date.now()): AgentStatusKey {
  if (st.osStatus !== "ATIVO" && st.kind === "IA") return "INATIVO";
  if (st.failures24h > 0 || st.blocked > 0) return "BLOQUEADO";
  const recent = st.lastActivityAt ? now - new Date(st.lastActivityAt).getTime() < WORKING_WINDOW_MS : false;
  if (st.running > 0 || st.inProgress > 0 || recent) return "TRABALHANDO";
  if (st.waiting > 0) return "AGUARDANDO";
  if (st.open > 0) return "DISPONIVEL";
  if (st.doneToday > 0) return "CONCLUIDO";
  return "DISPONIVEL";
}

/** Cor do selo de status nas telas. */
export const LIVE_TONE: Record<AgentStatusKey, "green" | "amber" | "red" | "blue" | "gray"> = { TRABALHANDO: "green", AGUARDANDO: "amber", BLOQUEADO: "red", DISPONIVEL: "blue", CONCLUIDO: "green", INATIVO: "gray" };

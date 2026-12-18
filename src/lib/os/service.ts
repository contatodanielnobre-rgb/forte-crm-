/**
 * FORTE OS — operações no banco. Recebe o `db` por parâmetro para rodar igual em produção (Postgres/Supabase)
 * e nos testes (PGlite em memória). Toda mudança gera um registro em os_events.
 */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import { AGENTS, DEPARTMENTS, OS_CATALOG_VERSION, type CriticalAction } from "./catalog";
import {
  OsRuleError, assertApprovalExecutable, assertCanComplete, assertRequestTransition, assertWithinBudget, canDecideApproval,
  canTransitionRequest, costUsd, isCriticalAction, isValidEvidence, wouldCreateCycle, type Evidence, type RequestStatus, type TaskStatus,
} from "./rules";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OsDb = PgDatabase<PgQueryResultHKT, typeof s, any>;
export type Actor = { userId?: string | null; agentId?: string | null; role?: string };

export async function logEvent(db: OsDb, e: { entityType: string; entityId: string; kind: string; actor?: Actor; body?: string; data?: unknown }) {
  await db.insert(s.osEvents).values({ entityType: e.entityType, entityId: e.entityId, kind: e.kind, actorUserId: e.actor?.userId ?? null, actorAgentId: e.actor?.agentId ?? null, body: e.body ?? null, data: (e.data ?? null) as never });
}

/** Grava/atualiza departamentos e agentes do catálogo. Não sobrescreve status, responsável nem ajustes feitos com versão igual ou maior. */
export async function syncOsCatalog(db: OsDb) {
  const deptIds = new Map<string, string>();
  for (const d of DEPARTMENTS) {
    const [row] = await db.insert(s.osDepartments)
      .values({ key: d.key, name: d.name, mission: d.mission, responsibilities: d.responsibilities, dataScopes: d.dataScopes, order: d.order, catalogVersion: OS_CATALOG_VERSION })
      .onConflictDoUpdate({ target: s.osDepartments.key, set: { name: d.name, mission: d.mission, responsibilities: d.responsibilities, dataScopes: d.dataScopes, order: d.order, catalogVersion: OS_CATALOG_VERSION, updatedAt: new Date() }, setWhere: sql`${s.osDepartments.catalogVersion} < ${OS_CATALOG_VERSION}` })
      .returning({ id: s.osDepartments.id });
    deptIds.set(d.key, row?.id ?? (await db.select({ id: s.osDepartments.id }).from(s.osDepartments).where(eq(s.osDepartments.key, d.key)))[0].id);
  }
  for (const a of AGENTS) {
    const departmentId = deptIds.get(a.department);
    if (!departmentId) throw new OsRuleError("CATALOGO", `Departamento ${a.department} inexistente para o agente ${a.key}.`);
    const v = { name: a.name, roleTitle: a.roleTitle, departmentId, objective: a.objective, responsibilities: a.responsibilities, instructions: a.instructions, tools: a.tools as string[], dataScopes: a.dataScopes as string[], limits: a.limits, qualityCriteria: a.qualityCriteria, kpis: a.kpis, deliveryFormat: a.deliveryFormat, protocol: a.protocol, model: a.model, dailyBudgetUsd: a.dailyBudgetUsd.toFixed(2), catalogVersion: OS_CATALOG_VERSION,
      kind: a.kind ?? "IA", autonomyLevel: a.autonomyLevel ?? 1, inOffice: a.inOffice ?? true, goals: a.goals ?? [],
      // v2: o time atual entra em operação (pedido do CEO em 18/12/2026); a reserva fica inativa. Só muda na troca de versão do catálogo.
      status: (a.inOffice ?? true) ? ("ATIVO" as const) : ("INATIVO" as const) };
    await db.insert(s.osAgents).values({ key: a.key, ...v })
      .onConflictDoUpdate({ target: s.osAgents.key, set: { ...v, updatedAt: new Date() }, setWhere: sql`${s.osAgents.catalogVersion} < ${OS_CATALOG_VERSION}` });
    // humano ↔ usuário do CRM (só preenche se ainda não houver vínculo; nunca vincula agente de IA a usuário)
    if (a.kind === "HUMANO" && a.userName) {
      await db.execute(sql`update os_agents set user_id = (select id from users where name = ${a.userName} and active and not is_demo order by created_at limit 1)
        where key = ${a.key} and user_id is null`);
    }
  }
  // tarefas já registradas pelas rotinas do Claude ganham o agente da área (o gatilho do banco faz o mapeamento)
  await db.execute(sql`update tasks set category = category where agent_id is null and category like 'Claude ·%'`);
  return { departments: DEPARTMENTS.length, agents: AGENTS.length };
}

async function deptIdByKey(db: OsDb, key: string) {
  const [d] = await db.select({ id: s.osDepartments.id }).from(s.osDepartments).where(eq(s.osDepartments.key, key));
  if (!d) throw new OsRuleError("DEPARTAMENTO", `Departamento inexistente: ${key}.`);
  return d.id;
}
async function agentByKey(db: OsDb, key: string) {
  const [a] = await db.select().from(s.osAgents).where(eq(s.osAgents.key, key));
  if (!a) throw new OsRuleError("AGENTE", `Agente inexistente: ${key}.`);
  return a;
}

// ───────── Demandas ─────────
export async function createRequest(db: OsDb, input: { title: string; description?: string; kind?: string; priority?: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA"; ownerDepartmentKey?: string; clientId?: string | null; leadId?: string | null; dueAt?: Date | null }, actor: Actor) {
  if (!input.title?.trim()) throw new OsRuleError("TITULO", "Informe o título da demanda.");
  const ownerDepartmentId = input.ownerDepartmentKey ? await deptIdByKey(db, input.ownerDepartmentKey) : null;
  const [r] = await db.insert(s.osRequests).values({ title: input.title.trim(), description: input.description ?? null, kind: input.kind ?? "geral", priority: input.priority ?? "MEDIA", ownerDepartmentId, clientId: input.clientId ?? null, leadId: input.leadId ?? null, dueAt: input.dueAt ?? null, requestedById: actor.userId ?? null }).returning();
  await logEvent(db, { entityType: "request", entityId: r.id, kind: "criado", actor, body: r.title });
  return r;
}

export async function setRequestStatus(db: OsDb, requestId: string, to: RequestStatus, actor: Actor, note?: string) {
  const [r] = await db.select().from(s.osRequests).where(eq(s.osRequests.id, requestId));
  if (!r) throw new OsRuleError("DEMANDA", "Demanda não encontrada.");
  if (r.status === to) return r;
  assertRequestTransition(r.status, to);
  const [u] = await db.update(s.osRequests).set({ status: to, closedAt: to === "CONCLUIDA" || to === "CANCELADA" ? new Date() : null, updatedAt: new Date() }).where(eq(s.osRequests.id, requestId)).returning();
  await logEvent(db, { entityType: "request", entityId: requestId, kind: "status", actor, body: note, data: { from: r.status, to } });
  return u;
}

// ───────── Tarefas ─────────
async function requestEdges(db: OsDb, requestId: string | null) {
  if (!requestId) return [] as [string, string][];
  const ids = (await db.select({ id: s.tasks.id }).from(s.tasks).where(eq(s.tasks.requestId, requestId))).map((x) => x.id);
  if (!ids.length) return [];
  const rows = await db.select().from(s.osTaskDependencies).where(inArray(s.osTaskDependencies.taskId, ids));
  return rows.map((d) => [d.taskId, d.dependsOnTaskId] as [string, string]);
}

export async function addDependency(db: OsDb, taskId: string, dependsOnTaskId: string, actor: Actor) {
  const [task] = await db.select({ requestId: s.tasks.requestId }).from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!task) throw new OsRuleError("TAREFA", "Tarefa não encontrada.");
  if (wouldCreateCycle(await requestEdges(db, task.requestId), taskId, dependsOnTaskId)) throw new OsRuleError("CICLO", "Essa dependência criaria um ciclo entre tarefas.");
  await db.insert(s.osTaskDependencies).values({ taskId, dependsOnTaskId }).onConflictDoNothing();
  await logEvent(db, { entityType: "task", entityId: taskId, kind: "dependencia", actor, data: { dependsOnTaskId } });
}

export async function addTask(db: OsDb, input: { requestId?: string | null; title: string; description?: string; departmentKey: string; agentKey?: string; assigneeId?: string | null; clientId?: string | null; requiresEvidence?: boolean; dueAt?: Date | null; priority?: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA"; dependsOn?: string[] }, actor: Actor) {
  const departmentId = await deptIdByKey(db, input.departmentKey);
  const agent = input.agentKey ? await agentByKey(db, input.agentKey) : null;
  if (agent && agent.departmentId !== departmentId) throw new OsRuleError("AGENTE_DEPARTAMENTO", `O agente ${agent.key} não pertence a este departamento.`);
  const [task] = await db.insert(s.tasks).values({ title: input.title, description: input.description ?? null, requestId: input.requestId ?? null, departmentId, agentId: agent?.id ?? null, assigneeId: input.assigneeId ?? null, clientId: input.clientId ?? null, requiresEvidence: input.requiresEvidence ?? true, dueAt: input.dueAt ?? null, priority: input.priority ?? "MEDIA", source: "forte_os" }).returning();
  await logEvent(db, { entityType: "task", entityId: task.id, kind: "criado", actor, body: task.title, data: { departmentKey: input.departmentKey, agentKey: input.agentKey ?? null } });
  for (const dep of input.dependsOn ?? []) await addDependency(db, task.id, dep, actor);
  if (input.requestId) {
    const [r] = await db.select({ status: s.osRequests.status }).from(s.osRequests).where(eq(s.osRequests.id, input.requestId));
    if (r && canTransitionRequest(r.status, "EM_EXECUCAO") && r.status !== "AGUARDANDO_APROVACAO") await setRequestStatus(db, input.requestId, "EM_EXECUCAO", actor);
  }
  return task;
}

async function depStatuses(db: OsDb, taskId: string) {
  const rows = await db.select({ status: s.tasks.status }).from(s.osTaskDependencies).innerJoin(s.tasks, eq(s.tasks.id, s.osTaskDependencies.dependsOnTaskId)).where(eq(s.osTaskDependencies.taskId, taskId));
  return rows.map((r) => r.status as TaskStatus);
}

export async function startTask(db: OsDb, taskId: string, actor: Actor) {
  const statuses = await depStatuses(db, taskId);
  if (statuses.some((x) => x !== "CONCLUIDA")) throw new OsRuleError("DEPENDENCIA_PENDENTE", "Há tarefas anteriores ainda não concluídas.");
  const [t] = await db.update(s.tasks).set({ status: "EM_ANDAMENTO", updatedAt: new Date() }).where(eq(s.tasks.id, taskId)).returning();
  if (!t) throw new OsRuleError("TAREFA", "Tarefa não encontrada.");
  await logEvent(db, { entityType: "task", entityId: taskId, kind: "status", actor, data: { to: "EM_ANDAMENTO" } });
  return t;
}

export async function attachEvidence(db: OsDb, taskId: string, evidence: Evidence[], actor: Actor) {
  if (!isValidEvidence(evidence)) throw new OsRuleError("EVIDENCIA_INVALIDA", "Evidência inválida: informe tipo e referência.");
  const [cur] = await db.select({ evidence: s.tasks.evidence }).from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!cur) throw new OsRuleError("TAREFA", "Tarefa não encontrada.");
  const stamped = evidence.map((e) => ({ ...e, at: new Date().toISOString(), by: actor.agentId ?? actor.userId ?? undefined }));
  const [t] = await db.update(s.tasks).set({ evidence: [...(cur.evidence ?? []), ...stamped], updatedAt: new Date() }).where(eq(s.tasks.id, taskId)).returning();
  await logEvent(db, { entityType: "task", entityId: taskId, kind: "evidencia", actor, data: stamped });
  return t;
}

export async function completeTask(db: OsDb, taskId: string, actor: Actor) {
  const [t] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!t) throw new OsRuleError("TAREFA", "Tarefa não encontrada.");
  assertCanComplete({ requiresEvidence: t.requiresEvidence, evidence: t.evidence }, await depStatuses(db, taskId));
  const [done] = await db.update(s.tasks).set({ status: "CONCLUIDA", completedAt: new Date(), updatedAt: new Date() }).where(eq(s.tasks.id, taskId)).returning();
  await logEvent(db, { entityType: "task", entityId: taskId, kind: "status", actor, data: { to: "CONCLUIDA" } });
  if (t.requestId) {
    const rest = await db.select({ status: s.tasks.status }).from(s.tasks).where(eq(s.tasks.requestId, t.requestId));
    const [r] = await db.select({ status: s.osRequests.status }).from(s.osRequests).where(eq(s.osRequests.id, t.requestId));
    if (rest.every((x) => x.status === "CONCLUIDA") && r?.status === "EM_EXECUCAO") await setRequestStatus(db, t.requestId, "CONCLUIDA", actor, "Todas as tarefas concluídas com evidência.");
  }
  return done;
}

export async function comment(db: OsDb, entityType: "request" | "task" | "approval", entityId: string, body: string, actor: Actor) {
  if (!body.trim()) throw new OsRuleError("COMENTARIO", "Comentário vazio.");
  await logEvent(db, { entityType, entityId, kind: "comentario", actor, body: body.trim() });
}

// ───────── Aprovações de ações críticas ─────────
export async function requestActionApproval(db: OsDb, input: { actionType: CriticalAction; title: string; summary?: string; payload?: unknown; requestId?: string | null; taskId?: string | null; clientId?: string | null; expiresAt?: Date | null }, actor: Actor) {
  if (!isCriticalAction(input.actionType)) throw new OsRuleError("ACAO", `Ação crítica desconhecida: ${input.actionType}.`);
  const [a] = await db.insert(s.osActionApprovals).values({ actionType: input.actionType, title: input.title, summary: input.summary ?? null, payload: (input.payload ?? null) as never, requestId: input.requestId ?? null, taskId: input.taskId ?? null, clientId: input.clientId ?? null, expiresAt: input.expiresAt ?? null, requestedByAgentId: actor.agentId ?? null, requestedByUserId: actor.userId ?? null }).returning();
  await logEvent(db, { entityType: "approval", entityId: a.id, kind: "criado", actor, body: a.title, data: { actionType: a.actionType } });
  if (input.requestId) {
    const [r] = await db.select({ status: s.osRequests.status }).from(s.osRequests).where(eq(s.osRequests.id, input.requestId));
    if (r && canTransitionRequest(r.status, "AGUARDANDO_APROVACAO")) await setRequestStatus(db, input.requestId, "AGUARDANDO_APROVACAO", actor);
  }
  return a;
}

export async function decideActionApproval(db: OsDb, approvalId: string, approve: boolean, actor: Required<Pick<Actor, "userId" | "role">>, note?: string) {
  if (!canDecideApproval(actor.role)) throw new OsRuleError("SEM_PERMISSAO", "Só o CEO pode decidir ações críticas.");
  const [a] = await db.select().from(s.osActionApprovals).where(eq(s.osActionApprovals.id, approvalId));
  if (!a) throw new OsRuleError("APROVACAO", "Pedido de aprovação não encontrado.");
  if (a.status !== "PENDENTE") throw new OsRuleError("JA_DECIDIDA", `Este pedido já está ${a.status}.`);
  const [u] = await db.update(s.osActionApprovals).set({ status: approve ? "APROVADA" : "REJEITADA", decidedById: actor.userId, decidedAt: new Date(), decisionNote: note ?? null }).where(eq(s.osActionApprovals.id, approvalId)).returning();
  await logEvent(db, { entityType: "approval", entityId: approvalId, kind: "aprovacao", actor, body: note, data: { approved: approve } });
  if (a.requestId) {
    const [r] = await db.select({ status: s.osRequests.status }).from(s.osRequests).where(eq(s.osRequests.id, a.requestId));
    if (r?.status === "AGUARDANDO_APROVACAO") await setRequestStatus(db, a.requestId, "EM_EXECUCAO", actor, approve ? "Aprovado pelo CEO." : "Rejeitado pelo CEO.");
  }
  return u;
}

/** Marca como executada. Só chamar DEPOIS de executar de fato a ação aprovada; recusa se não houver aprovação válida. */
export async function markApprovalExecuted(db: OsDb, approvalId: string, actor: Actor, result?: unknown) {
  const [a] = await db.select().from(s.osActionApprovals).where(eq(s.osActionApprovals.id, approvalId));
  if (!a) throw new OsRuleError("APROVACAO", "Pedido de aprovação não encontrado.");
  assertApprovalExecutable(a.status, a.expiresAt);
  const [u] = await db.update(s.osActionApprovals).set({ status: "EXECUTADA", executedAt: new Date() }).where(eq(s.osActionApprovals.id, approvalId)).returning();
  await logEvent(db, { entityType: "approval", entityId: approvalId, kind: "execucao", actor, data: result });
  return u;
}

// ───────── Execuções de agente (registro + teto de gasto) ─────────
export async function agentSpentTodayUsd(db: OsDb, agentId: string, now = new Date()) {
  const start = new Date(now); start.setUTCHours(0, 0, 0, 0);
  const [r] = await db.select({ total: sql<string>`coalesce(sum(${s.osAgentRuns.costUsd}), 0)` }).from(s.osAgentRuns).where(and(eq(s.osAgentRuns.agentId, agentId), gte(s.osAgentRuns.createdAt, start)));
  return Number(r?.total ?? 0);
}

export async function startAgentRun(db: OsDb, input: { agentKey: string; trigger?: "manual" | "rotina" | "fluxo"; requestId?: string | null; taskId?: string | null; clientId?: string | null; input?: unknown; attempt?: number }, actor: Actor) {
  const agent = await agentByKey(db, input.agentKey);
  if (agent.status !== "ATIVO") throw new OsRuleError("AGENTE_INATIVO", `O agente ${agent.name} está ${agent.status}.`);
  assertWithinBudget(await agentSpentTodayUsd(db, agent.id), Number(agent.dailyBudgetUsd));
  const [run] = await db.insert(s.osAgentRuns).values({ agentId: agent.id, trigger: input.trigger ?? "manual", requestId: input.requestId ?? null, taskId: input.taskId ?? null, clientId: input.clientId ?? null, input: (input.input ?? null) as never, attempt: input.attempt ?? 1, status: "EXECUTANDO", startedAt: new Date(), model: agent.model }).returning();
  await logEvent(db, { entityType: "agent_run", entityId: run.id, kind: "execucao", actor: { ...actor, agentId: agent.id }, data: { status: "EXECUTANDO" } });
  return run;
}

export async function finishAgentRun(db: OsDb, runId: string, result: { ok: boolean; output?: unknown; error?: string; model?: string; inputTokens?: number; outputTokens?: number }) {
  const [run] = await db.select().from(s.osAgentRuns).where(eq(s.osAgentRuns.id, runId));
  if (!run) throw new OsRuleError("EXECUCAO", "Execução não encontrada.");
  const model = result.model ?? run.model;
  const inT = result.inputTokens ?? 0, outT = result.outputTokens ?? 0;
  const cost = model && (inT || outT) ? costUsd(model, inT, outT) : 0;
  const [u] = await db.update(s.osAgentRuns).set({ status: result.ok ? "SUCESSO" : "FALHA", output: (result.output ?? null) as never, error: result.error ?? null, model, inputTokens: inT, outputTokens: outT, costUsd: cost.toFixed(6), finishedAt: new Date() }).where(eq(s.osAgentRuns.id, runId)).returning();
  await logEvent(db, { entityType: "agent_run", entityId: runId, kind: result.ok ? "execucao" : "falha", actor: { agentId: run.agentId }, body: result.error, data: { costUsd: cost, inputTokens: inT, outputTokens: outT } });
  return u;
}

export async function setAgentStatus(db: OsDb, agentKey: string, status: "INATIVO" | "ATIVO" | "PAUSADO", actor: Required<Pick<Actor, "userId" | "role">>) {
  if (!canDecideApproval(actor.role)) throw new OsRuleError("SEM_PERMISSAO", "Só o CEO pode ativar ou pausar agentes.");
  const agent = await agentByKey(db, agentKey);
  const [u] = await db.update(s.osAgents).set({ status, updatedAt: new Date() }).where(eq(s.osAgents.id, agent.id)).returning();
  await logEvent(db, { entityType: "agent", entityId: agent.id, kind: "status", actor, data: { from: agent.status, to: status } });
  return u;
}

/** `db.execute` devolve um array no postgres-js (produção) e `{ rows }` no PGlite (testes): normaliza. */
export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: T[] })?.rows ?? [])) as T[];
}

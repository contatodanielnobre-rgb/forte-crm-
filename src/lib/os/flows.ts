/**
 * ESCRITÓRIO v2 — fluxos entre departamentos, por REGRAS (sem IA, custo zero).
 *
 * Cada evento real do CRM (lead novo, mudança de etapa, venda, cliente novo, agendamento, tarefa concluída, criativo)
 * aciona SÓ o agente responsável: cria a tarefa dele no CRM, grava o histórico (os_events) e avisa quem precisa saber.
 * Nenhum agente "trabalha" por animação: o que aparece no escritório é o que estes fluxos e as pessoas registraram.
 *
 * Idempotente: cada gatilho tem uma chave (dedupe_key); repetir o mesmo evento não duplica tarefas.
 * Recebe o `db` por parâmetro para rodar igual em produção e nos testes (PGlite).
 */
import { and, eq, lt, ne, sql } from "drizzle-orm";
import * as s from "@/db/schema";
import type { OsDb } from "./service";
import { requestActionApproval, rowsOf } from "./service";

export type FlowEvent =
  | { type: "lead.criado"; leadId: string }
  | { type: "lead.etapa"; leadId: string; stageId: string }
  | { type: "cliente.criado"; clientId: string }
  | { type: "agendamento.criado"; agendamentoId: string }
  | { type: "tarefa.concluida"; taskId: string }
  | { type: "criativo.solicitado"; clientId: string | null; brief: string; dueAt?: Date | null; creativeId?: string | null }
  | { type: "criativo.etapa"; creativeId: string; from: string; to: string };

export type FlowActor = { userId?: string | null };
export type FlowResult = { tasks: string[]; skipped: boolean };

const DAY = 86_400_000;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Grava o evento com a chave; devolve false se o gatilho já tinha rodado (não repete). */
async function claim(db: OsDb, key: string, e: { entityType: string; entityId: string; kind: string; body?: string; data?: unknown; actor?: FlowActor; agentId?: string | null }) {
  const rows = await db.insert(s.osEvents).values({
    entityType: e.entityType, entityId: e.entityId, kind: e.kind, body: e.body ?? null, data: (e.data ?? null) as never,
    actorUserId: e.actor?.userId ?? null, actorAgentId: e.agentId ?? null, dedupeKey: key,
  }).onConflictDoNothing().returning({ id: s.osEvents.id });
  return rows.length > 0;
}

async function agent(db: OsDb, key: string) {
  const [a] = await db.select().from(s.osAgents).where(eq(s.osAgents.key, key));
  return a ?? null;
}

/** Cria a tarefa no CRM para o agente (humano recebe como responsável; IA fica na fila do agente). */
export async function assignToAgent(db: OsDb, agentKey: string, input: {
  title: string; description?: string; leadId?: string | null; clientId?: string | null; dueAt?: Date | null;
  priority?: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA"; requiresEvidence?: boolean; actor?: FlowActor; reason: string;
}) {
  const a = await agent(db, agentKey);
  if (!a) return null; // catálogo ainda não sincronizado: não inventa responsável
  const [task] = await db.insert(s.tasks).values({
    title: input.title, description: input.description ?? null, leadId: input.leadId ?? null, clientId: input.clientId ?? null,
    dueAt: input.dueAt ?? null, priority: input.priority ?? "MEDIA", source: "forte_os", category: "Fluxo",
    agentId: a.id, departmentId: a.departmentId, assigneeId: a.kind === "HUMANO" ? a.userId : null, requiresEvidence: input.requiresEvidence ?? false,
  }).returning({ id: s.tasks.id });
  await db.insert(s.osEvents).values({ entityType: "task", entityId: task.id, kind: "atribuido", actorUserId: input.actor?.userId ?? null, actorAgentId: a.id, body: input.title, data: { motivo: input.reason, agente: a.key } as never });
  if (a.kind === "HUMANO" && a.userId) {
    await db.insert(s.notifications).values({ userId: a.userId, title: `Nova tarefa: ${input.title}`, body: input.reason, href: "/forte-os/agentes/" + a.key, kind: input.priority === "URGENTE" || input.priority === "ALTA" ? "warning" : "info" });
  }
  return task.id;
}

/** Avisa o CEO (usuário vinculado ao perfil Daniel Nobre — CEO; sem vínculo, os administradores). */
export async function notifyCeo(db: OsDb, title: string, body: string, href: string, kind: "info" | "warning" | "success" | "danger" = "info") {
  const [ceo] = await db.select({ userId: s.osAgents.userId }).from(s.osAgents).where(eq(s.osAgents.key, "ceo_humano"));
  const ids = ceo?.userId ? [ceo.userId] : (await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.role, "ADMIN"), eq(s.users.active, true)))).map((u) => u.id);
  if (ids.length) await db.insert(s.notifications).values(ids.map((userId) => ({ userId, title, body, href, kind })));
}

// ───────── Fluxo comercial ─────────
async function leadCreated(db: OsDb, leadId: string, actor?: FlowActor): Promise<FlowResult> {
  const [lead] = await db.select().from(s.leads).where(eq(s.leads.id, leadId));
  if (!lead || lead.isDemo) return { tasks: [], skipped: true };
  if (!(await claim(db, `lead:${leadId}:criado`, { entityType: "lead", entityId: leadId, kind: "fluxo", body: "Novo lead → Prospecção (Vinicios)", actor }))) return { tasks: [], skipped: true };
  const id = await assignToAgent(db, "sdr", {
    title: `Qualificar lead: ${lead.name}${lead.company ? ` (${lead.company})` : ""}`, leadId, dueAt: new Date(Date.now() + DAY),
    description: "Analisar origem, presença digital e dor principal. Se qualificado, mover para Qualificação (aciona o agendamento).", reason: "Lead novo no pipeline", actor,
  });
  return { tasks: id ? [id] : [], skipped: false };
}

async function leadStage(db: OsDb, leadId: string, stageId: string, actor?: FlowActor): Promise<FlowResult> {
  const [lead] = await db.select().from(s.leads).where(eq(s.leads.id, leadId));
  const [stage] = await db.select().from(s.pipelineStages).where(eq(s.pipelineStages.id, stageId));
  if (!lead || !stage || lead.isDemo) return { tasks: [], skipped: true };
  const who = `${lead.name}${lead.company ? ` (${lead.company})` : ""}`;
  const key = `lead:${leadId}:etapa:${stageId}`;
  const n = stage.name.toLowerCase();
  type Plan = { agent: string; title: string; description: string; due: number; priority?: "ALTA" | "MEDIA"; label: string };
  let plan: Plan | null = null;
  if (stage.isWon) {
    const [client] = await db.select({ id: s.clients.id }).from(s.clients).where(eq(s.clients.leadId, leadId));
    return saleClosed(db, leadId, client?.id ?? null, actor);
  } else if (stage.isLost) {
    if (!lead.lossReasonId) plan = { agent: "closer", title: `Registrar motivo de perda: ${who}`, description: "Lead marcado como perdido sem motivo. Registrar o motivo para a análise de perdas.", due: 1, label: "Perdido → Closer" };
  } else if (n.includes("qualifica")) {
    plan = { agent: "agendamento", title: `Agendar reunião: ${who}`, description: "Lead qualificado. Verificar disponibilidade, agendar e preparar as informações para o Closer.", due: 1, priority: "ALTA", label: "Qualificado → Agendamento (Leticia)" };
  } else if (n.includes("reuni") && n.includes("agend")) {
    plan = { agent: "closer", title: `Preparar reunião: ${who}`, description: "Analisar histórico, necessidades e objeções prováveis; montar o roteiro e a proposta base.", due: 1, priority: "ALTA", label: "Reunião agendada → Closer" };
  } else if (n.includes("reuni") && n.includes("realiz")) {
    plan = { agent: "closer", title: `Registrar resultado da reunião: ${who}`, description: "Registrar o que foi conversado, objeções e próximo passo (proposta ou perda).", due: 1, label: "Reunião realizada → Closer" };
  } else if (n.includes("proposta")) {
    plan = { agent: "closer", title: `Acompanhar proposta: ${who}`, description: "Follow-up da proposta em até 2 dias. Valores só dentro das condições aprovadas.", due: 2, label: "Proposta enviada → Closer" };
  } else if (n.includes("negocia")) {
    plan = { agent: "closer", title: `Estratégia de fechamento: ${who}`, description: "Mapear objeções e recomendar a estratégia de fechamento ao CEO.", due: 1, label: "Negociação → Closer" };
  }
  if (!plan) return { tasks: [], skipped: true };
  if (!(await claim(db, key, { entityType: "lead", entityId: leadId, kind: "fluxo", body: plan.label, actor }))) return { tasks: [], skipped: true };
  const id = await assignToAgent(db, plan.agent, { title: plan.title, description: plan.description, leadId, dueAt: new Date(Date.now() + plan.due * DAY), priority: plan.priority, reason: plan.label, actor });
  return { tasks: id ? [id] : [], skipped: false };
}

/** Venda fechada: Dener (onboarding), Railson (acompanhamento), Paula (financeiro) e aviso ao CEO. */
async function saleClosed(db: OsDb, leadId: string, clientId: string | null, actor?: FlowActor): Promise<FlowResult> {
  const [lead] = await db.select().from(s.leads).where(eq(s.leads.id, leadId));
  if (!lead || lead.isDemo) return { tasks: [], skipped: true };
  if (!(await claim(db, `venda:${leadId}`, { entityType: "lead", entityId: leadId, kind: "fluxo", body: "Venda fechada → Operações, Sucesso do Cliente e Financeiro", actor }))) return { tasks: [], skipped: true };
  const value = Number(lead.value ?? 0);
  const who = `${lead.name}${lead.company ? ` (${lead.company})` : ""}`;
  const tasks: string[] = [];
  const fin = await assignToAgent(db, "financeiro", {
    title: `Lançar contrato e cobrança: ${who}`, clientId, leadId, dueAt: new Date(Date.now() + DAY), priority: "ALTA",
    description: `Venda registrada pelo Closer${value ? ` no valor de ${brl(value)}` : " sem valor no lead"}. Conferir plano, valor mensal, vencimento e forma de pagamento.`, reason: "Venda fechada", actor,
  });
  if (fin) tasks.push(fin);
  if (clientId) tasks.push(...(await onboardClient(db, clientId, actor)).tasks);
  await notifyCeo(db, `Venda fechada: ${who}`, `${value ? brl(value) + " · " : ""}Dener, Railson e Paula foram acionados.`, "/forte-os", "success");
  return { tasks, skipped: false };
}

// ───────── Fluxo de novos clientes ─────────
async function onboardClient(db: OsDb, clientId: string, actor?: FlowActor): Promise<FlowResult> {
  const [c] = await db.select().from(s.clients).where(eq(s.clients.id, clientId));
  if (!c || c.isDemo) return { tasks: [], skipped: true };
  if (!(await claim(db, `cliente:${clientId}:onboarding`, { entityType: "client", entityId: clientId, kind: "fluxo", body: "Novo cliente → Operações e Sucesso do Cliente", actor }))) return { tasks: [], skipped: true };
  const name = c.name.trim();
  const tasks = [
    await assignToAgent(db, "gestor_projetos", { title: `Iniciar onboarding: ${name}`, clientId, dueAt: new Date(Date.now() + 2 * DAY), priority: "ALTA", description: "Abrir grupo, briefing, acessos e primeira entrega. Distribuir as demandas entre os departamentos e acompanhar a jornada.", reason: "Novo cliente", actor }),
    await assignToAgent(db, "customer_success", { title: `Plano de acompanhamento: ${name}`, clientId, dueAt: new Date(Date.now() + 3 * DAY), description: "Registrar expectativas, metas do cliente e agenda de reuniões de acompanhamento.", reason: "Novo cliente", actor }),
  ].filter((x): x is string => !!x);
  return { tasks, skipped: false };
}

// ───────── Agendamento público (/agendar) ─────────
async function bookingCreated(db: OsDb, id: string, actor?: FlowActor): Promise<FlowResult> {
  const [b] = await db.select().from(s.agendamentos).where(eq(s.agendamentos.id, id));
  if (!b || b.status === "CANCELADO") return { tasks: [], skipped: true };
  if (!(await claim(db, `agendamento:${id}`, { entityType: "agendamento", entityId: id, kind: "fluxo", body: "Reunião agendada → Agendamento e Closer", actor }))) return { tasks: [], skipped: true };
  const when = fmt(b.startAt);
  const tasks = [await assignToAgent(db, "agendamento", { title: `Confirmar reunião: ${b.nome} · ${when}`, leadId: b.leadId, dueAt: new Date(Math.max(Date.now() + 3_600_000, b.startAt.getTime() - DAY)), description: `Motivo: ${b.motivo}. Confirmação ao lead só com aprovação (mensagem externa).`, reason: "Reunião agendada pelo site", actor })];
  // o Closer só ganha a preparação se a mudança de etapa do lead ainda não criou uma
  const closer = await agent(db, "closer");
  const open = closer && b.leadId ? await db.select({ id: s.tasks.id }).from(s.tasks).where(and(eq(s.tasks.leadId, b.leadId), eq(s.tasks.agentId, closer.id), ne(s.tasks.status, "CONCLUIDA"))) : [];
  if (!open.length) tasks.push(await assignToAgent(db, "closer", { title: `Preparar reunião: ${b.nome} · ${when}`, leadId: b.leadId, dueAt: new Date(b.startAt.getTime() - 3_600_000), priority: "ALTA", description: `Motivo informado: ${b.motivo}.`, reason: "Reunião agendada pelo site", actor }));
  const ids = tasks.filter((x): x is string => !!x);
  return { tasks: ids, skipped: false };
}

// ───────── Operação e marketing ─────────
async function taskDone(db: OsDb, taskId: string, actor?: FlowActor): Promise<FlowResult> {
  const [t] = await db.select().from(s.tasks).where(eq(s.tasks.id, taskId));
  if (!t || t.status !== "CONCLUIDA") return { tasks: [], skipped: true };
  if (!(await claim(db, `tarefa:${taskId}:concluida`, { entityType: "task", entityId: taskId, kind: "status", body: t.title, data: { to: "CONCLUIDA" }, actor, agentId: t.agentId }))) return { tasks: [], skipped: true };
  // criativo entregue pela Aninha → Pedro analisa os resultados
  const [creative] = await db.select().from(s.adCreatives).where(eq(s.adCreatives.taskId, taskId));
  if (creative) {
    const id = await assignToAgent(db, "gestor_trafego", { title: `Subir e testar criativo: ${creative.name}`, clientId: creative.clientId, dueAt: new Date(Date.now() + DAY), description: "Criativo entregue pela Social Media. Colocar em teste e registrar as métricas no módulo de criativos.", reason: "Criativo entregue", actor });
    return { tasks: id ? [id] : [], skipped: false };
  }
  return { tasks: [], skipped: false };
}

async function creativeRequested(db: OsDb, e: { clientId: string | null; brief: string; dueAt?: Date | null; creativeId?: string | null }, actor?: FlowActor): Promise<FlowResult> {
  const [client] = e.clientId ? await db.select({ name: s.clients.name }).from(s.clients).where(eq(s.clients.id, e.clientId)) : [];
  const pedro = await agent(db, "gestor_trafego");
  const id = await assignToAgent(db, "social_media", {
    title: `Criativo${client ? ` para ${client.name.trim()}` : ""}: ${e.brief.slice(0, 80)}`, clientId: e.clientId, dueAt: e.dueAt ?? new Date(Date.now() + 3 * DAY), priority: "ALTA",
    description: `Pedido do Tráfego (Pedro Sobral): ${e.brief}`, requiresEvidence: true, reason: "Pedido de criativo do Tráfego", actor,
  });
  if (id && e.creativeId) await db.update(s.adCreatives).set({ taskId: id, updatedAt: new Date() }).where(eq(s.adCreatives.id, e.creativeId));
  if (id) await db.insert(s.osEvents).values({ entityType: "creative", entityId: e.creativeId ?? id, kind: "fluxo", body: "Pedido de criativo → Social Media (Aninha)", actorUserId: actor?.userId ?? null, actorAgentId: pedro?.id ?? null });
  return { tasks: id ? [id] : [], skipped: false };
}

async function creativeStage(db: OsDb, creativeId: string, from: string, to: string, actor?: FlowActor): Promise<FlowResult> {
  const [c] = await db.select().from(s.adCreatives).where(eq(s.adCreatives.id, creativeId));
  if (!c) return { tasks: [], skipped: true };
  const pedro = await agent(db, "gestor_trafego");
  await db.insert(s.osEvents).values({ entityType: "creative", entityId: creativeId, kind: "status", body: c.name, data: { from, to } as never, actorUserId: actor?.userId ?? null, actorAgentId: pedro?.id ?? null });
  // escalar mexe em orçamento → nível 3: vira pedido de aprovação do CEO, nunca execução direta
  if (to === "EM_ESCALA" && (await claim(db, `criativo:${creativeId}:escala`, { entityType: "creative", entityId: creativeId, kind: "aprovacao", body: "Pedido de escala enviado ao CEO" }))) {
    await requestActionApproval(db, { actionType: "ALTERAR_ORCAMENTO", title: `Escalar criativo: ${c.name}`, summary: `Pedro Sobral pediu escala. Investimento até agora: ${brl(Number(c.spend))}, ${c.leads} leads.`, clientId: c.clientId, payload: { creativeId } }, { agentId: pedro?.id ?? null, userId: actor?.userId ?? null });
    await notifyCeo(db, `Aprovação: escalar criativo ${c.name}`, "Escalar aumenta o orçamento da campanha. Decida no Forte OS.", "/forte-os", "warning");
  }
  return { tasks: [], skipped: false };
}

export async function runFlow(db: OsDb, ev: FlowEvent, actor?: FlowActor): Promise<FlowResult> {
  switch (ev.type) {
    case "lead.criado": return leadCreated(db, ev.leadId, actor);
    case "lead.etapa": return leadStage(db, ev.leadId, ev.stageId, actor);
    case "cliente.criado": return onboardClient(db, ev.clientId, actor);
    case "agendamento.criado": return bookingCreated(db, ev.agendamentoId, actor);
    case "tarefa.concluida": return taskDone(db, ev.taskId, actor);
    case "criativo.solicitado": return creativeRequested(db, ev, actor);
    case "criativo.etapa": return creativeStage(db, ev.creativeId, ev.from, ev.to, actor);
  }
}

/** Versão para as telas: um erro no fluxo nunca derruba a ação do usuário; fica registrado como falha no histórico. */
export async function runFlowSafe(db: OsDb, ev: FlowEvent, actor?: FlowActor): Promise<FlowResult> {
  try { return await runFlow(db, ev, actor); } catch (e) {
    console.error("[fluxo]", ev.type, e);
    try { await db.insert(s.osEvents).values({ entityType: "fluxo", entityId: ev.type, kind: "falha", body: String((e as Error)?.message ?? e).slice(0, 500), data: ev as never, actorUserId: actor?.userId ?? null }); } catch { /* sem banco: só o log */ }
    return { tasks: [], skipped: true };
  }
}

// ───────── Varredura diária (cron existente) — Dener, Railson e Pedro ─────────
export async function runDailySweep(db: OsDb, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const out = { atrasadas: 0, clientesSemContato: 0, criativosParados: 0, relatorio: false };

  // Dener: tarefas atrasadas → responsável avisado (uma vez por tarefa) e resumo ao CEO (uma vez por dia)
  const late = await db.select({ id: s.tasks.id, title: s.tasks.title, assigneeId: s.tasks.assigneeId, agentId: s.tasks.agentId, dueAt: s.tasks.dueAt })
    .from(s.tasks).where(and(ne(s.tasks.status, "CONCLUIDA"), lt(s.tasks.dueAt, now)));
  out.atrasadas = late.length;
  for (const t of late) {
    if (t.assigneeId && (await claim(db, `atraso:${t.id}`, { entityType: "task", entityId: t.id, kind: "alerta", body: "Tarefa atrasada (cobrada pelo Head de Operações)" }))) {
      await db.insert(s.notifications).values({ userId: t.assigneeId, title: `Tarefa atrasada: ${t.title}`, body: "Atualize o andamento ou o prazo.", href: "/tarefas", kind: "warning" });
    }
  }

  // Railson: cliente ativo sem nenhum contato registrado há 14 dias → tarefa de acompanhamento (uma por cliente por semana)
  const week = `${now.getUTCFullYear()}-${Math.floor((now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / (7 * DAY))}`;
  const quiet = rowsOf<{ id: string; name: string }>(await db.execute(sql`select c.id, trim(c.name) as name from clients c
      where c.status in ('ATIVO','ONBOARDING') and not c.is_demo
        and not exists (select 1 from interactions i where i.client_id = c.id and i.created_at > ${new Date(now.getTime() - 14 * DAY)})
        and not exists (select 1 from appointments a where a.client_id = c.id and a.start_at between ${new Date(now.getTime() - 14 * DAY)} and ${now})`));
  for (const c of quiet) {
    if (await claim(db, `cs:${c.id}:${week}`, { entityType: "client", entityId: c.id, kind: "alerta", body: "Sem contato registrado há 14 dias" })) {
      out.clientesSemContato++;
      await assignToAgent(db, "customer_success", { title: `Contato de acompanhamento: ${c.name}`, clientId: c.id, dueAt: new Date(now.getTime() + DAY), description: "Nenhuma interação ou reunião registrada nos últimos 14 dias. Verificar satisfação, entregas e riscos.", reason: "Cliente sem contato há 14 dias" });
    }
  }

  // Pedro: criativo em teste há mais de 7 dias → decidir (aprovar, pré-escala ou reprovar)
  const stale = await db.select().from(s.adCreatives).where(and(eq(s.adCreatives.stage, "EM_TESTE"), lt(s.adCreatives.publishedAt, new Date(now.getTime() - 7 * DAY).toISOString().slice(0, 10))));
  for (const c of stale) {
    if (await claim(db, `criativo:${c.id}:teste7d`, { entityType: "creative", entityId: c.id, kind: "alerta", body: "Em teste há mais de 7 dias" })) {
      out.criativosParados++;
      await assignToAgent(db, "gestor_trafego", { title: `Decidir teste do criativo: ${c.name}`, clientId: c.clientId, dueAt: new Date(now.getTime() + DAY), description: "Em teste há mais de 7 dias. Classificar: aprovado, pré-escala ou reprovado, com o motivo.", reason: "Teste de criativo vencido" });
    }
  }

  // Dener: relatório operacional do dia, calculado sem IA, guardado no histórico e enviado ao CEO
  if (await claim(db, `relatorio:dener:${day}`, { entityType: "report", entityId: day, kind: "relatorio", body: "Relatório operacional diário" })) {
    const open = rowsOf<{ abertas: number; andamento: number; concluidas24h: number }>(await db.execute(sql`select
        count(*) filter (where status <> 'CONCLUIDA')::int as abertas,
        count(*) filter (where status = 'EM_ANDAMENTO')::int as andamento,
        count(*) filter (where status = 'CONCLUIDA' and completed_at > ${new Date(now.getTime() - DAY)})::int as concluidas24h
      from tasks`));
    const r = { ...open[0], atrasadas: out.atrasadas, clientesSemContato: quiet.length, criativosParados: stale.length };
    await db.update(s.osEvents).set({ data: r as never }).where(eq(s.osEvents.dedupeKey, `relatorio:dener:${day}`));
    const dener = await agent(db, "gestor_projetos");
    if (dener) await db.update(s.osEvents).set({ actorAgentId: dener.id }).where(eq(s.osEvents.dedupeKey, `relatorio:dener:${day}`));
    if (out.atrasadas || quiet.length) {
      await notifyCeo(db, `Operação hoje: ${out.atrasadas} tarefa(s) atrasada(s)`, `${r.abertas} abertas · ${r.concluidas24h} concluídas em 24 h · ${quiet.length} cliente(s) sem contato há 14 dias.`, "/forte-os", out.atrasadas ? "warning" : "info");
    }
    out.relatorio = true;
  }
  return out;
}


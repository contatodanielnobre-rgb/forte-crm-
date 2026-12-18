/** Time do escritório (humanos e agentes de IA) com indicadores e status calculados a partir do banco. Uma consulta só. */
import { sql } from "drizzle-orm";
import { rowsOf, type OsDb } from "./service";
import { AGENT_STATUS, agentStatus, type AgentStats, type AgentStatusKey } from "./status";

export type TeamMember = {
  id: string; key: string; name: string; roleTitle: string; kind: "IA" | "HUMANO"; department: string; departmentKey: string;
  autonomyLevel: number; userId: string | null; model: string | null;
  stats: AgentStats; status: AgentStatusKey; statusLabel: string;
};
export type TeamTask = { id: string; agentKey: string; title: string; status: string; dueAt: string | null; client: string | null; lead: string | null; completedAt: string | null; createdAt: string };

export async function loadTeam(db: OsDb, opts: { includeReserve?: boolean } = {}) {
  const rows = rowsOf<Record<string, unknown> & { osStatus: AgentStats["osStatus"]; kind: "IA" | "HUMANO"; lastActivityAt: string | Date | null }>(await db.execute(sql`
    with ceo as (select user_id from os_agents where key = 'ceo_humano'),
    t as (
      select t.agent_id,
        count(*) filter (where t.status <> 'CONCLUIDA')::int as open,
        count(*) filter (where t.status = 'EM_ANDAMENTO')::int as in_progress,
        count(*) filter (where t.status <> 'CONCLUIDA' and t.due_at < now())::int as overdue,
        count(*) filter (where t.status = 'CONCLUIDA' and t.completed_at > now() - interval '24 hours')::int as done_today,
        count(*) filter (where t.status = 'PENDENTE' and t.category like 'Claude ·%' and t.assignee_id = (select user_id from ceo))::int as waiting_ceo,
        count(*) filter (where t.status <> 'CONCLUIDA' and exists (select 1 from os_task_dependencies d join tasks x on x.id = d.depends_on_task_id where d.task_id = t.id and x.status <> 'CONCLUIDA'))::int as blocked,
        max(greatest(t.updated_at, coalesce(t.completed_at, t.created_at))) as last_task
      from tasks t where t.agent_id is not null group by t.agent_id),
    ap as (select requested_by_agent_id as agent_id, count(*)::int as n from os_action_approvals where status = 'PENDENTE' group by 1),
    ev as (select actor_agent_id as agent_id, count(*) filter (where kind = 'falha' and created_at > now() - interval '24 hours')::int as fails, max(created_at) as last_ev from os_events where actor_agent_id is not null group by 1),
    ru as (select agent_id, count(*) filter (where status = 'EXECUTANDO')::int as running, count(*) filter (where status = 'FALHA' and created_at > now() - interval '24 hours')::int as fails from os_agent_runs group by 1)
    select a.id, a.key, a.name, a.role_title as "roleTitle", a.kind, d.name as department, d.key as "departmentKey", a.autonomy_level as "autonomyLevel",
      a.user_id as "userId", a.model, a.status as "osStatus", a.in_office as "inOffice",
      coalesce(t.open, 0) as open, coalesce(t.in_progress, 0) as "inProgress", coalesce(t.overdue, 0) as overdue, coalesce(t.done_today, 0) as "doneToday",
      coalesce(t.waiting_ceo, 0) + coalesce(ap.n, 0) as waiting, coalesce(t.blocked, 0) as blocked,
      coalesce(ev.fails, 0) + coalesce(ru.fails, 0) as "failures24h", coalesce(ru.running, 0) as running,
      greatest(t.last_task, ev.last_ev) as "lastActivityAt"
    from os_agents a join os_departments d on d.id = a.department_id
    left join t on t.agent_id = a.id left join ap on ap.agent_id = a.id left join ev on ev.agent_id = a.id left join ru on ru.agent_id = a.id
    ${opts.includeReserve ? sql`` : sql`where a.in_office`}
    order by d."order", a.name`));
  const now = Date.now();
  return rows.map((r) => {
    const stats: AgentStats = {
      osStatus: r.osStatus, kind: r.kind, open: Number(r.open), inProgress: Number(r.inProgress), overdue: Number(r.overdue), doneToday: Number(r.doneToday),
      waiting: Number(r.waiting), blocked: Number(r.blocked), failures24h: Number(r.failures24h), running: Number(r.running),
      lastActivityAt: r.lastActivityAt ? new Date(r.lastActivityAt).toISOString() : null,
    };
    const status = agentStatus(stats, now);
    return {
      id: String(r.id), key: String(r.key), name: String(r.name), roleTitle: String(r.roleTitle), kind: r.kind, department: String(r.department), departmentKey: String(r.departmentKey),
      autonomyLevel: Number(r.autonomyLevel), userId: (r.userId as string) ?? null, model: (r.model as string) ?? null, stats, status, statusLabel: AGENT_STATUS[status],
    } satisfies TeamMember;
  });
}

/** Tarefas do time: abertas + concluídas nas últimas 24 h (para filas do escritório e painéis). */
export async function loadTeamTasks(db: OsDb, agentKey?: string, limit = 300): Promise<TeamTask[]> {
  const rows = rowsOf<Record<string, unknown>>(await db.execute(sql`select t.id, a.key as "agentKey", t.title, t.status, t.due_at as "dueAt", trim(c.name) as client, l.name as lead, t.completed_at as "completedAt", t.created_at as "createdAt"
    from tasks t join os_agents a on a.id = t.agent_id left join clients c on c.id = t.client_id left join leads l on l.id = t.lead_id
    where (t.status <> 'CONCLUIDA' or t.completed_at > now() - interval '24 hours') ${agentKey ? sql`and a.key = ${agentKey}` : sql``}
    order by (t.status = 'CONCLUIDA'), t.due_at nulls last, t.created_at desc limit ${limit}`));
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return rows.map((r) => ({ id: String(r.id), agentKey: String(r.agentKey), title: String(r.title), status: String(r.status), dueAt: iso(r.dueAt), client: (r.client as string) ?? null, lead: (r.lead as string) ?? null, completedAt: iso(r.completedAt), createdAt: iso(r.createdAt)! }));
}

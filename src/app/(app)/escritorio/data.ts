import { db } from "@/db";
import { sql } from "drizzle-orm";
import { can } from "@/lib/permissions";
import type { SessionUser } from "@/lib/auth";
import { adsWeekSummary, metaAdsConfigured, type AdsWeekRow } from "@/lib/meta-ads/client";
import type { OsDb } from "@/lib/os/service";
import { loadTeam, loadTeamTasks, type TeamMember, type TeamTask } from "@/lib/os/team";

/** Dados reais do CRM que alimentam o escritório virtual (uma consulta só). */
export type OfficeData = {
  users: { id: string; name: string; role: string }[];
  tasks: { title: string; status: string; dueAt: string | null; client: string | null; assigneeId: string | null; category: string; agentId: string | null }[];
  /** Trabalho registrado pelo Claude (tarefas com categoria "Claude · <departamento>"): abertas e concluídas nas últimas 24 h. */
  claude: { title: string; status: string; category: string; at: string }[];
  clients: { name: string; status: string; service: string | null }[];
  approvals: { title: string; client: string; status: string }[];
  journey: { client: string; pending: number; next: string | null }[];
  contracts: { client: string; status: string }[];
  installments: { client: string; status: string; amount: number; dueDate: string }[] | null;
  appointments: { title: string; startAt: string; client: string | null; owner: string | null }[];
  prospects: { status: string; n: number }[];
  leads: { stage: string; n: number }[];
  feed: { summary: string; at: string; user: string | null; entity: string }[];
  /** Meta Ads, últimos 7 dias por conta. null = sem permissão para ver; off = não conectado; error = a Meta recusou. */
  ads: { state: "ok"; rows: AdsWeekRow[] } | { state: "off" | "error"; rows: [] } | null;
  /** Time real (Forte OS): humanos e agentes de IA com status calculado dos registros. Vazio se o catálogo ainda não foi aplicado. */
  team: TeamMember[];
  /** Tarefas atribuídas a cada agente pelos fluxos e pelas rotinas (abertas + concluídas em 24 h). */
  teamTasks: TeamTask[];
  loadedAt: string;
};

export async function loadOfficeData(user: SessionUser): Promise<OfficeData> {
  const finance = can(user.role, "finance.view");
  const rows = (await db.execute(sql`select json_build_object(
    'users', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'role', role) order by role, name) from users where active and not is_demo), '[]'),
    'tasks', coalesce((select json_agg(json_build_object('title', t.title, 'status', t.status, 'dueAt', t.due_at, 'client', trim(c.name), 'assigneeId', t.assignee_id, 'category', t.category, 'agentId', t.agent_id) order by t.due_at nulls last)
        from tasks t left join clients c on c.id = t.client_id where t.status <> 'CONCLUIDA'), '[]'),
    'claude', coalesce((select json_agg(json_build_object('title', title, 'status', status, 'category', category, 'at', coalesce(completed_at, created_at)) order by coalesce(completed_at, created_at) desc)
        from tasks where category like 'Claude ·%' and (status <> 'CONCLUIDA' or completed_at > now() - interval '24 hours')), '[]'),
    'clients', coalesce((select json_agg(json_build_object('name', trim(name), 'status', status, 'service', service) order by name) from clients where not is_demo and status in ('ONBOARDING','ATIVO')), '[]'),
    'approvals', coalesce((select json_agg(json_build_object('title', title, 'client', client_name, 'status', status) order by created_at desc)
        from approvals where status in ('AGUARDANDO','AJUSTES')), '[]'),
    'journey', coalesce((select json_agg(x) from (
        select trim(c.name) as client, count(*) filter (where j.status <> 'CONCLUIDO')::int as pending,
          (array_agg(j.key::text order by j."order") filter (where j.status <> 'CONCLUIDO'))[1] as next
        from clients c join journey_steps j on j.client_id = c.id
        where not c.is_demo and c.status in ('ONBOARDING','ATIVO') group by c.name) x where pending > 0), '[]'),
    'contracts', coalesce((select json_agg(json_build_object('client', trim(c.name), 'status', k.status))
        from contracts k join clients c on c.id = k.client_id where not c.is_demo and c.status in ('ONBOARDING','ATIVO') and k.status in ('PENDENTE','ENVIADO')), '[]'),
    'installments', ${finance ? sql`coalesce((select json_agg(json_build_object('client', trim(c.name), 'status', i.status, 'amount', i.amount::float, 'dueDate', i.due_date) order by i.due_date)
        from installments i join clients c on c.id = i.client_id where not c.is_demo and i.status in ('PENDENTE','ATRASADO','PARCIAL') and i.due_date < now() + interval '15 days'), '[]')` : sql`null`},
    'appointments', coalesce((select json_agg(json_build_object('title', a.title, 'startAt', a.start_at, 'client', trim(c.name), 'owner', u.name) order by a.start_at)
        from appointments a left join clients c on c.id = a.client_id left join users u on u.id = a.owner_id
        where not a.is_demo and a.status = 'AGENDADO' and a.start_at between now() - interval '1 hour' and now() + interval '7 days'), '[]'),
    'prospects', coalesce((select json_agg(x) from (select status, count(*)::int as n from prospects group by status) x), '[]'),
    'leads', coalesce((select json_agg(x) from (select s.name as stage, count(*)::int as n from leads l join pipeline_stages s on s.id = l.stage_id
        where not l.is_demo group by s.name, s."order" order by s."order") x), '[]'),
    'feed', coalesce((select json_agg(x) from (select a.summary, a.created_at as at, u.name as user, a.entity from audit_logs a left join users u on u.id = a.user_id
        order by a.created_at desc limit 30) x), '[]')
  ) as r`)) as unknown as { r: Omit<OfficeData, "loadedAt"> }[];
  let ads: OfficeData["ads"] = null;
  if (can(user.role, "ads.view")) {
    if (!metaAdsConfigured()) ads = { state: "off", rows: [] };
    else try { ads = { state: "ok", rows: await adsWeekSummary() }; } catch (e) { console.warn("[escritório] Meta Ads indisponível:", (e as Error).message?.slice(0, 200)); ads = { state: "error", rows: [] }; }
  }
  let team: TeamMember[] = [], teamTasks: TeamTask[] = [];
  try { [team, teamTasks] = await Promise.all([loadTeam(db as unknown as OsDb), loadTeamTasks(db as unknown as OsDb)]); }
  catch (e) { console.warn("[escritório] time do Forte OS indisponível:", (e as Error).message?.slice(0, 200)); }
  return { ...rows[0].r, ads, team, teamTasks, loadedAt: new Date().toISOString() };
}

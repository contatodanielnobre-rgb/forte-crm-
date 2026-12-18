import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { desc, eq, sql } from "drizzle-orm";
import { Bot, User, ArrowLeft, ListChecks, Target, History, AlertTriangle, Gauge } from "lucide-react";
import { db, t } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import { AUTONOMY_LEVELS } from "@/lib/os/catalog";
import { rowsOf, type OsDb } from "@/lib/os/service";
import { loadTeam, loadTeamTasks } from "@/lib/os/team";
import { agentKpis, fmtKpi } from "@/lib/os/kpis";
import { LIVE_TONE } from "@/lib/os/status";
import { moveAgentTaskForm, setAgentActiveForm } from "../../actions";

export const dynamic = "force-dynamic";
const osDb = db as unknown as OsDb;
const tz = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const TASK_LABEL: Record<string, string> = { PENDENTE: "Pendente", EM_ANDAMENTO: "Em execução", CONCLUIDA: "Concluída" };

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const [a] = await db.select({ name: t.osAgents.name }).from(t.osAgents).where(eq(t.osAgents.key, key));
  return { title: `${a?.name ?? "Agente"} · Forte OS` };
}

export default async function AgentPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const user = await requireUser();
  const [agent] = await db.select().from(t.osAgents).where(eq(t.osAgents.key, key));
  if (!agent) notFound();
  // gestão vê todos; o profissional vinculado vê o próprio painel
  if (!can(user.role, "os.view") && agent.userId !== user.id) redirect("/sem-acesso");
  const [dept] = await db.select().from(t.osDepartments).where(eq(t.osDepartments.id, agent.departmentId));
  const [member] = (await loadTeam(osDb, { includeReserve: true })).filter((m) => m.key === key);
  const [tasks, kpis, history, runs] = await Promise.all([
    loadTeamTasks(osDb, key, 200),
    agentKpis(osDb, key),
    db.execute(sql`select e.id, e.kind, e.body, e.created_at as at, u.name as "user" from os_events e left join users u on u.id = e.actor_user_id
      where e.actor_agent_id = ${agent.id} or (e.entity_type = 'task' and e.entity_id in (select id from tasks where agent_id = ${agent.id}))
      order by e.created_at desc limit 40`),
    db.select().from(t.osAgentRuns).where(eq(t.osAgentRuns.agentId, agent.id)).orderBy(desc(t.osAgentRuns.createdAt)).limit(10),
  ]);
  const events = rowsOf<{ id: string; kind: string; body: string | null; at: string; user: string | null }>(history);
  const open = tasks.filter((x) => x.status !== "CONCLUIDA");
  const doing = open.filter((x) => x.status === "EM_ANDAMENTO");
  const done = tasks.filter((x) => x.status === "CONCLUIDA");
  const next = [...open].sort((a, b) => (a.dueAt ? +new Date(a.dueAt) : Infinity) - (b.dueAt ? +new Date(b.dueAt) : Infinity)).slice(0, 5);
  const late = open.filter((x) => x.dueAt && new Date(x.dueAt) < new Date());
  const errors = events.filter((e) => e.kind === "falha");
  const isCeo = user.role === "ADMIN";
  const human = agent.kind === "HUMANO";

  const TaskRow = ({ x }: { x: (typeof tasks)[number] }) => (
    <li className="py-3 flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{x.title}</p>
        <p className="text-xs text-muted">{TASK_LABEL[x.status] ?? x.status}{x.client ? ` · ${x.client}` : x.lead ? ` · lead ${x.lead}` : ""}{x.dueAt ? ` · prazo ${tz(x.dueAt)}` : ""}{x.completedAt ? ` · concluída ${tz(x.completedAt)}` : ""}</p>
      </div>
      {x.status !== "CONCLUIDA" && (
        <form action={moveAgentTaskForm.bind(null, key, x.id, "CONCLUIDA")} className="flex gap-2 items-center">
          {x.status === "PENDENTE" && <button formAction={moveAgentTaskForm.bind(null, key, x.id, "EM_ANDAMENTO")} className="btn-secondary btn-sm">Iniciar</button>}
          <input name="nota" placeholder="Entrega / link (evidência)" className="input h-8 w-52" />
          <button className="btn-primary btn-sm">Concluir</button>
        </form>
      )}
    </li>
  );

  return (
    <div className="p-6 space-y-5">
      <Link href="/forte-os" className="text-sm text-muted hover:text-fg inline-flex items-center gap-1"><ArrowLeft size={14} /> Painel do CEO</Link>
      <PageHeader
        title={<span className="flex items-center gap-2">{human ? <User size={20} /> : <Bot size={20} className="text-brand" />} {agent.name} {member && <Badge tone={LIVE_TONE[member.status]}>{member.statusLabel}</Badge>}</span>}
        subtitle={`${agent.roleTitle} · ${dept?.name ?? ""} · ${human ? "Profissional humano" : "Agente de IA"}${agent.inOffice ? "" : " · reserva (fora do time atual)"}`}
        actions={!human && isCeo ? (
          <form className="flex gap-2">
            {agent.status !== "ATIVO" && <button formAction={setAgentActiveForm.bind(null, key, "ATIVO")} className="btn-primary btn-sm">Ativar</button>}
            {agent.status === "ATIVO" && <button formAction={setAgentActiveForm.bind(null, key, "PAUSADO")} className="btn-secondary btn-sm">Pausar</button>}
          </form>
        ) : undefined}
      />

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4 lg:col-span-2 space-y-3 text-sm">
          <p><b>Missão:</b> {agent.objective}</p>
          <p><b>Como trabalha:</b> {agent.instructions}</p>
          <p><b>Autonomia — nível {agent.autonomyLevel}:</b> {AUTONOMY_LEVELS[agent.autonomyLevel as 1 | 2 | 3]}</p>
          <div><b>Responsabilidades</b><ul className="list-disc pl-5 mt-1 grid sm:grid-cols-2 gap-x-6">{agent.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul></div>
          <p><b>Limites:</b> {agent.limits.join(" ")}</p>
          {!human && <p className="text-muted">Execução: tarefas criadas pelos fluxos do CRM (regras, sem custo) e pelas rotinas agendadas do Claude. Status calculado das tarefas e execuções registradas, nunca de animação.</p>}
        </div>
        <div className="card p-4 space-y-3">
          <p className="font-medium flex items-center gap-2"><Gauge size={16} className="text-brand" /> Indicadores</p>
          <dl className="space-y-2 text-sm">
            {kpis.length ? kpis.map((k) => <div key={k.label} className="flex justify-between gap-3"><dt className="text-muted">{k.label}</dt><dd className={k.value === null ? "text-muted" : "font-semibold"} title={k.hint}>{fmtKpi(k)}</dd></div>)
              : <p className="text-muted">Sem indicadores definidos para este perfil.</p>}
          </dl>
          <p className="font-medium flex items-center gap-2 pt-2"><Target size={16} className="text-brand" /> Metas</p>
          <ul className="list-disc pl-5 text-sm">{(agent.goals.length ? agent.goals : ["Sem meta registrada"]).map((g) => <li key={g}>{g}</li>)}</ul>
          <p className="text-xs text-muted">KPIs da ficha: {agent.kpis.join(" · ")}</p>
        </div>
      </div>

      <div className="grid sm:grid-cols-4 gap-3">
        {[["Pendentes", open.length - doing.length], ["Em execução", doing.length], ["Concluídas (24 h)", done.length], ["Atrasadas", late.length]].map(([l, v]) => (
          <div key={l as string} className="card p-3"><p className="text-xs text-muted">{l}</p><p className="text-2xl font-semibold">{v}</p></div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4 lg:col-span-2">
          <p className="font-medium flex items-center gap-2 mb-1"><ListChecks size={16} className="text-brand" /> Tarefas</p>
          {open.length === 0 && done.length === 0 ? <p className="text-sm text-muted">Nenhuma tarefa registrada para este perfil.</p> : (
            <ul className="divide-y divide-line">{[...open, ...done].map((x) => <TaskRow key={x.id} x={x} />)}</ul>
          )}
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            <p className="font-medium mb-2">Próximas prioridades</p>
            {next.length ? <ol className="list-decimal pl-5 text-sm space-y-1">{next.map((x) => <li key={x.id}>{x.title}{x.dueAt ? <span className="text-muted"> · {tz(x.dueAt)}</span> : null}</li>)}</ol> : <p className="text-sm text-muted">Fila vazia.</p>}
          </div>
          <div className="card p-4">
            <p className="font-medium flex items-center gap-2 mb-2"><AlertTriangle size={16} className="text-brand" /> Erros e bloqueios</p>
            {!errors.length && !late.length && !member?.stats.blocked && !member?.stats.waiting ? <p className="text-sm text-muted">Nenhum.</p> : (
              <ul className="text-sm space-y-1">
                {late.length > 0 && <li>{late.length} tarefa(s) atrasada(s)</li>}
                {member?.stats.blocked ? <li>{member.stats.blocked} tarefa(s) presa(s) por dependência</li> : null}
                {member?.stats.waiting ? <li>{member.stats.waiting} item(ns) aguardando decisão do CEO</li> : null}
                {errors.slice(0, 5).map((e) => <li key={e.id} className="text-red-500">{tz(e.at)} · {e.body}</li>)}
              </ul>
            )}
          </div>
          {!human && (
            <div className="card p-4">
              <p className="font-medium mb-2">Últimas execuções</p>
              {runs.length ? <ul className="text-sm space-y-1">{runs.map((r) => <li key={r.id}>{tz(r.createdAt)} · {r.trigger} · {r.status}{Number(r.costUsd) ? ` · US$ ${Number(r.costUsd).toFixed(4)}` : ""}</li>)}</ul>
                : <p className="text-sm text-muted">Nenhuma execução de IA registrada no CRM. O trabalho deste agente hoje vem dos fluxos por regras e das rotinas do Claude (aparecem como tarefas).</p>}
            </div>
          )}
        </div>
      </div>

      <div className="card p-4">
        <p className="font-medium flex items-center gap-2 mb-2"><History size={16} className="text-brand" /> Histórico de atividades</p>
        {events.length ? <ul className="text-sm divide-y divide-line">{events.map((e) => <li key={e.id} className="py-2 grid grid-cols-[92px_1fr] gap-3"><time className="text-muted tabular-nums">{tz(e.at)}</time><span>{e.kind === "falha" ? <Badge tone="red">erro</Badge> : null} {e.body ?? e.kind}{e.user ? <span className="text-muted"> · {e.user}</span> : null}</span></li>)}</ul>
          : <p className="text-sm text-muted">Sem registros ainda.</p>}
      </div>
    </div>
  );
}

import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { Building2, Bot, ShieldAlert, CircleDollarSign, Wallet, Handshake, Megaphone, ListChecks, HeartHandshake, AlertTriangle, User } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Badge, Empty } from "@/components/ui";
import { GLOBAL_LIMITS, OS_TOOLS, CRITICAL_ACTIONS, AUTONOMY_LEVELS } from "@/lib/os/catalog";
import { rowsOf, type OsDb } from "@/lib/os/service";
import { loadTeam } from "@/lib/os/team";
import { LIVE_TONE } from "@/lib/os/status";
import { executiveKpis, fmtKpi, type Kpi } from "@/lib/os/kpis";
import { adsWeekSummary, metaAdsConfigured } from "@/lib/meta-ads/client";
import { decideApprovalForm } from "./actions";

export const metadata = { title: "Forte OS · FORTE CRM" };
export const dynamic = "force-dynamic";

const osDb = db as unknown as OsDb;
const STATUS_TONE = { ATIVO: "green", PAUSADO: "amber", INATIVO: "gray" } as const;
const tz = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function load() {
  const [departments, agents, team, k, approvals, events] = await Promise.all([
    db.select().from(t.osDepartments).orderBy(asc(t.osDepartments.order)),
    db.select().from(t.osAgents),
    loadTeam(osDb),
    executiveKpis(osDb),
    db.select().from(t.osActionApprovals).where(eq(t.osActionApprovals.status, "PENDENTE")).orderBy(desc(t.osActionApprovals.createdAt)).limit(20),
    db.execute(sql`select e.id, e.kind, e.body, e.created_at as at, e.entity_type as "entityType", a.name as agent, u.name as "user"
      from os_events e left join os_agents a on a.id = e.actor_agent_id left join users u on u.id = e.actor_user_id
      order by e.created_at desc limit 25`),
  ]);
  let ads: { spend: number; leads: number; campaigns: number } | null = null;
  if (metaAdsConfigured()) {
    try { const rows = await adsWeekSummary(); const on = rows.filter((r) => r.spend > 0); ads = { spend: on.reduce((n, r) => n + r.spend, 0), leads: on.reduce((n, r) => n + (r.messages || r.leads || 0), 0), campaigns: on.length }; } catch { ads = null; }
  }
  return { departments, agents, team, k, approvals, events: rowsOf<{ id: string; kind: string; body: string | null; at: string; entityType: string; agent: string | null; user: string | null }>(events), ads };
}

function Section({ title, icon: Icon, items, href }: { title: string; icon: typeof Wallet; items: Kpi[]; href?: string }) {
  return (
    <div className="card p-4">
      <p className="font-medium flex items-center gap-2 mb-3"><Icon size={16} className="text-brand" /> {title}{href && <Link href={href} className="ml-auto text-xs text-muted hover:text-fg">abrir →</Link>}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        {items.map((i) => (
          <div key={i.label} className="min-w-0"><dt className="text-muted text-xs">{i.label}</dt><dd className={i.value === null ? "text-muted" : "font-semibold"} title={i.hint}>{fmtKpi(i)}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export default async function ForteOsPage() {
  await requirePage("os.view");
  let data: Awaited<ReturnType<typeof load>>;
  try { data = await load(); } catch (e) {
    console.error("[forte-os]", e);
    return <div className="p-6"><PageHeader title="Forte OS" /><Empty icon={Building2} title="A estrutura do escritório ainda não foi aplicada neste banco." hint="Ela é criada pelas migrações 0200 e 0600 no próximo deploy de produção." /></div>;
  }
  const { departments, agents, team, k, approvals, events, ads } = data;
  const ia = team.filter((m) => m.kind === "IA");
  const working = ia.filter((m) => m.status === "TRABALHANDO").length;
  const pend = team.reduce((n, m) => n + m.stats.open, 0), done = team.reduce((n, m) => n + m.stats.doneToday, 0);
  return (
    <div className="p-6 space-y-6">
      <PageHeader title="Painel do CEO" subtitle="A Forte inteira em uma tela. Todos os números vêm do CRM; quando não há registro, aparece “sem registro”." />

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Section title="Financeiro" icon={Wallet} href="/financeiro" items={[
          { label: "Faturamento (recebido no mês)", value: k.faturamento_mes, format: "brl" }, { label: "Receita recorrente (MRR)", value: k.mrr, format: "brl" },
          { label: "Inadimplência", value: k.inadimplencia, format: "brl" }, { label: "Contratos sem valor", value: k.contratos_sem_valor },
          { label: "Despesas", value: null, hint: "o CRM ainda não registra despesas" }, { label: "Lucro", value: null, hint: "depende das despesas" }]} />
        <Section title="Comercial" icon={Handshake} href="/pipeline" items={[
          { label: "Leads (30 dias)", value: k.leads_30d }, { label: "Oportunidades em aberto", value: k.oportunidades }, { label: "Reuniões (próx. 7 dias)", value: k.reunioes_7d },
          { label: "Propostas em aberto", value: k.propostas }, { label: "Vendas (30 dias)", value: k.vendas_30d }, { label: "Conversão (90 dias)", value: k.conversao_90d, format: "pct" }]} />
        <Section title="Marketing" icon={Megaphone} href="/trafego" items={[
          { label: "Investimento Meta (7 dias)", value: ads?.spend ?? null, format: "brl", hint: ads ? undefined : "Meta não conectada ou indisponível" },
          { label: "Resultados Meta (7 dias)", value: ads?.leads ?? null }, { label: "CPL (7 dias)", value: ads && ads.leads ? ads.spend / ads.leads : null, format: "brl" },
          { label: "Contas com campanha ativa", value: ads?.campaigns ?? null }, { label: "Leads de anúncio no CRM (30 dias)", value: k.leads_anuncio_30d },
          { label: "Criativos (teste / escala)", value: k.criativos, hint: `${k.criativos_teste} em teste · ${k.criativos_escala} em pré-escala/escala` }]} />
        <Section title="Operações" icon={ListChecks} href="/tarefas" items={[
          { label: "Tarefas abertas", value: k.tarefas_abertas }, { label: "Atrasadas", value: k.tarefas_atrasadas }, { label: "Concluídas (7 dias)", value: k.tarefas_concluidas_7d },
          { label: "Projetos em andamento", value: k.projetos_em_andamento }, { label: "Entregas aguardando cliente", value: k.entregas_aguardando_cliente },
          { label: "Produtividade (7 dias)", value: Number(k.tarefas_concluidas_7d) + Number(k.tarefas_abertas) ? Math.round((1000 * Number(k.tarefas_concluidas_7d)) / (Number(k.tarefas_concluidas_7d) + Number(k.tarefas_abertas))) / 10 : null, format: "pct", hint: "concluídas ÷ (concluídas + abertas)" }]} />
        <Section title="Clientes" icon={HeartHandshake} href="/clientes" items={[
          { label: "Clientes ativos", value: k.clientes_ativos }, { label: "Em onboarding", value: k.clientes_onboarding }, { label: "Em risco (sem contato 14 dias)", value: k.clientes_em_risco },
          { label: "Cancelamentos (90 dias)", value: k.cancelamentos_90d }, { label: "Satisfação", value: null, hint: "ainda não há pesquisa registrada" }]} />
        <Section title="Agentes" icon={Bot} items={[
          { label: "Agentes de IA no time", value: ia.length }, { label: "Trabalhando agora", value: working }, { label: "Tarefas pendentes do time", value: pend },
          { label: "Concluídas em 24 h", value: done }, { label: "Erros de execução (7 dias)", value: k.erros_7d }, { label: "Custo de IA no mês (US$)", value: k.custo_ia_mes, hint: "só chamadas registradas no CRM" }]} />
      </div>

      <div className="card p-4">
        <p className="font-medium flex items-center gap-2 mb-1"><ShieldAlert size={16} className="text-brand" /> Aprovações executivas (nível 3)</p>
        <p className="text-sm text-muted mb-3">Pagamentos, contratos, orçamento, contratações e decisões estratégicas só acontecem depois da sua decisão aqui.</p>
        {approvals.length === 0 ? <p className="text-sm text-muted">Nada aguardando sua decisão.</p> : (
          <ul className="divide-y divide-line">
            {approvals.map((a) => (
              <li key={a.id} className="py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1"><p className="font-medium">{a.title}</p><p className="text-sm text-muted">{(CRITICAL_ACTIONS as Record<string, string>)[a.actionType] ?? a.actionType}{a.summary ? ` · ${a.summary}` : ""} · {tz(a.createdAt)}</p></div>
                <form action={decideApprovalForm.bind(null, a.id, true)} className="flex gap-2 items-center">
                  <input name="nota" placeholder="Observação (opcional)" className="input h-8 w-48" />
                  <button className="btn-primary btn-sm">Aprovar</button>
                  <button formAction={decideApprovalForm.bind(null, a.id, false)} className="btn-secondary btn-sm">Rejeitar</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-end gap-3"><h2 className="text-lg font-semibold">Time da Forte</h2><span className="text-sm text-muted">Status calculado das tarefas e execuções registradas · <Link href="/escritorio" className="underline">ver no escritório 3D</Link></span></div>
        {team.length === 0 ? <Empty icon={Bot} title="Time ainda não sincronizado." hint="O próximo deploy de produção grava o catálogo v2." /> : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {team.map((m) => (
              <Link key={m.key} href={`/forte-os/agentes/${m.key}`} className="card p-4 hover:border-brand/50 transition block">
                <div className="flex items-center gap-2">
                  {m.kind === "HUMANO" ? <User size={16} className="text-muted" /> : <Bot size={16} className="text-brand" />}
                  <span className="font-semibold">{m.name}</span>
                  <Badge tone={LIVE_TONE[m.status]} className="ml-auto">{m.statusLabel}</Badge>
                </div>
                <p className="text-sm text-muted mt-1">{m.roleTitle} · {m.department} · {m.kind === "HUMANO" ? "Humano" : `IA · nível ${m.autonomyLevel}`}</p>
                <p className="text-sm mt-2">{m.stats.open} aberta(s){m.stats.inProgress ? ` · ${m.stats.inProgress} em execução` : ""}{m.stats.overdue ? <span className="text-red-500"> · {m.stats.overdue} atrasada(s)</span> : null}{m.stats.waiting ? <span className="text-amber-500"> · {m.stats.waiting} aguardando você</span> : null}{m.stats.doneToday ? ` · ${m.stats.doneToday} feita(s) em 24 h` : ""}</p>
                {m.stats.lastActivityAt && <p className="text-xs text-muted mt-1">Última atividade: {tz(m.stats.lastActivityAt)}</p>}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card p-4">
        <p className="font-medium flex items-center gap-2 mb-3"><AlertTriangle size={16} className="text-brand" /> Últimas atividades e alertas</p>
        {events.length === 0 ? <p className="text-sm text-muted">Nenhum registro ainda. Os fluxos gravam aqui cada acionamento entre departamentos.</p> : (
          <ul className="text-sm divide-y divide-line">
            {events.map((e) => (
              <li key={e.id} className="py-2 grid grid-cols-[92px_1fr] gap-3">
                <time className="text-muted tabular-nums">{tz(e.at)}</time>
                <span>{e.kind === "falha" ? <Badge tone="red">erro</Badge> : e.kind === "alerta" ? <Badge tone="amber">alerta</Badge> : null} <b>{e.agent ?? e.user ?? "Sistema"}</b> · {e.body ?? e.kind}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="card p-4">
        <summary className="cursor-pointer font-semibold">Departamentos, fichas dos agentes e regras ({departments.length} departamentos · {agents.length} fichas, {agents.filter((a) => !a.inOffice).length} na reserva)</summary>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
          {departments.map((d) => (
            <div key={d.id} className="rounded-xl border border-line p-4 space-y-3">
              <div><h3 className="font-semibold">{d.name}</h3><p className="text-sm text-muted">{d.mission}</p></div>
              {agents.filter((a) => a.departmentId === d.id).map((a) => (
                <details key={a.id} className="rounded-lg border border-line p-3">
                  <summary className="cursor-pointer flex items-center justify-between gap-2">
                    <span><strong>{a.name}</strong> · {a.roleTitle}{!a.inOffice && <span className="text-muted"> · reserva</span>}</span>
                    <Badge tone={a.kind === "HUMANO" ? "blue" : STATUS_TONE[a.status]}>{a.kind === "HUMANO" ? "HUMANO" : a.status}</Badge>
                  </summary>
                  <div className="mt-3 space-y-2 text-sm">
                    <p><b>Missão:</b> {a.objective}</p>
                    <p><b>Autonomia:</b> {AUTONOMY_LEVELS[a.autonomyLevel as 1 | 2 | 3]}</p>
                    <p><b>Modelo:</b> {a.model ?? "sem IA"} · <b>Teto diário:</b> US$ {Number(a.dailyBudgetUsd).toFixed(2)}</p>
                    <p><b>Ferramentas:</b> {a.tools.map((k) => (OS_TOOLS as Record<string, { label: string }>)[k]?.label ?? k).join(" · ")}</p>
                    <p><b>Limites:</b> {a.limits.join(" ")}</p>
                    <p><b>KPIs:</b> {a.kpis.join(" · ")}</p>
                  </div>
                </details>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-2">
          <h3 className="font-semibold flex items-center gap-2"><CircleDollarSign size={16} /> Regras que valem para todos os agentes</h3>
          <ul className="list-disc pl-5 text-sm space-y-1">{GLOBAL_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
          <ul className="text-sm space-y-1">{Object.entries(AUTONOMY_LEVELS).map(([n, txt]) => <li key={n}><b>Nível {n}:</b> {txt}</li>)}</ul>
          <p className="text-sm text-muted">Ações que sempre exigem aprovação do CEO: {Object.values(CRITICAL_ACTIONS).join("; ")}.</p>
        </div>
      </details>
    </div>
  );
}

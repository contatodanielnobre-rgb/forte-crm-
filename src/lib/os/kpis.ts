/**
 * Indicadores do escritório calculados por SQL comum sobre os dados do CRM (sem IA, sem custo).
 * Quando o dado não existe no CRM, o valor vem como null e a tela mostra "sem registro" — nunca um número inventado.
 */
import { sql } from "drizzle-orm";
import { rowsOf, type OsDb } from "./service";

export type Kpi = { label: string; value: number | null; format?: "int" | "brl" | "pct"; hint?: string };

/** Painel executivo: um número por linha, tudo do banco. */
export async function executiveKpis(db: OsDb) {
  const [r] = rowsOf<Record<string, number | null>>(await db.execute(sql`select
    (select coalesce(sum(amount), 0) from payments p join clients c on c.id = p.client_id where not c.is_demo and p.paid_at >= date_trunc('month', now()))::float as faturamento_mes,
    (select coalesce(sum(contract_value), 0) from clients where not is_demo and status = 'ATIVO')::float as mrr,
    (select coalesce(sum(i.amount), 0) from installments i join clients c on c.id = i.client_id where not c.is_demo and i.status = 'ATRASADO')::float as inadimplencia,
    (select count(*) from contracts k join clients c on c.id = k.client_id where not c.is_demo and c.status in ('ATIVO','ONBOARDING') and k.total_value = 0)::int as contratos_sem_valor,
    (select count(*) from leads where not is_demo and not archived and won_at is null and lost_at is null)::int as leads_abertos,
    (select count(*) from leads where not is_demo and entered_at > now() - interval '30 days')::int as leads_30d,
    (select count(*) from leads l join pipeline_stages s on s.id = l.stage_id where not l.is_demo and not l.archived and not s.is_won and not s.is_lost and not s.is_default)::int as oportunidades,
    (select count(*) from appointments where not is_demo and status = 'AGENDADO' and start_at between now() and now() + interval '7 days')::int as reunioes_7d,
    (select count(*) from appointments where not is_demo and status = 'REALIZADO' and start_at > now() - interval '30 days')::int as reunioes_realizadas_30d,
    (select count(*) from leads l join pipeline_stages s on s.id = l.stage_id where not l.is_demo and not l.archived and s.name ilike '%proposta%')::int as propostas,
    (select count(*) from leads where not is_demo and won_at > now() - interval '30 days')::int as vendas_30d,
    (select coalesce(sum(value), 0) from leads where not is_demo and won_at > now() - interval '30 days')::float as receita_vendas_30d,
    (select case when count(*) filter (where won_at is not null or lost_at is not null) = 0 then null
       else round(100.0 * count(*) filter (where won_at is not null) / count(*) filter (where won_at is not null or lost_at is not null), 1) end
       from leads where not is_demo and entered_at > now() - interval '90 days')::float as conversao_90d,
    (select count(*) from leads where not is_demo and ad_platform is not null and entered_at > now() - interval '30 days')::int as leads_anuncio_30d,
    (select count(*) from ad_creatives)::int as criativos,
    (select count(*) from ad_creatives where stage = 'EM_TESTE')::int as criativos_teste,
    (select count(*) from ad_creatives where stage in ('PRE_ESCALA','EM_ESCALA'))::int as criativos_escala,
    (select count(*) from tasks where status <> 'CONCLUIDA')::int as tarefas_abertas,
    (select count(*) from tasks where status <> 'CONCLUIDA' and due_at < now())::int as tarefas_atrasadas,
    (select count(*) from tasks where status = 'CONCLUIDA' and completed_at > now() - interval '7 days')::int as tarefas_concluidas_7d,
    (select count(distinct client_id) from journey_steps j join clients c on c.id = j.client_id where not c.is_demo and c.status in ('ATIVO','ONBOARDING') and j.status <> 'CONCLUIDO')::int as projetos_em_andamento,
    (select count(*) from approvals where status in ('AGUARDANDO','AJUSTES'))::int as entregas_aguardando_cliente,
    (select count(*) from clients where not is_demo and status = 'ATIVO')::int as clientes_ativos,
    (select count(*) from clients where not is_demo and status = 'ONBOARDING')::int as clientes_onboarding,
    (select count(*) from clients where not is_demo and status = 'ENCERRADO' and updated_at > now() - interval '90 days')::int as cancelamentos_90d,
    (select count(*) from clients c where not c.is_demo and c.status in ('ATIVO','ONBOARDING')
       and not exists (select 1 from interactions i where i.client_id = c.id and i.created_at > now() - interval '14 days')
       and not exists (select 1 from appointments a where a.client_id = c.id and a.start_at between now() - interval '14 days' and now()))::int as clientes_em_risco,
    (select count(*) from os_action_approvals where status = 'PENDENTE')::int as aprovacoes_pendentes,
    (select count(*) from os_events where kind = 'falha' and created_at > now() - interval '7 days')::int as erros_7d,
    (select coalesce(sum(cost_usd), 0) from os_agent_runs where created_at > date_trunc('month', now()))::float as custo_ia_mes`));
  return r;
}

/** Indicadores do painel individual de cada agente (os do briefing que o CRM consegue medir). */
export async function agentKpis(db: OsDb, key: string): Promise<Kpi[]> {
  const one = async (q: ReturnType<typeof sql>) => rowsOf<Record<string, number | null>>(await db.execute(q))[0] ?? {};
  switch (key) {
    case "sdr": {
      const r = await one(sql`select
        (select count(*) from prospects)::int as prospects,
        (select count(*) from prospects where status <> 'ENCONTRADA')::int as abordagens,
        (select count(*) from prospects where status in ('INTERESSADA','CONVERTIDA'))::int as respostas,
        (select count(*) from leads where not is_demo and entered_at > now() - interval '30 days')::int as leads,
        (select count(*) from leads l join pipeline_stages s on s.id = l.stage_id where not l.is_demo and not s.is_default and not s.is_lost)::int as qualificados,
        (select count(*) from agendamentos where created_at > now() - interval '30 days')::int as reunioes`);
      const taxa = r.abordagens ? Math.round((1000 * Number(r.respostas)) / Number(r.abordagens)) / 10 : null;
      return [{ label: "Prospects identificados", value: r.prospects }, { label: "Abordagens", value: r.abordagens }, { label: "Respostas", value: r.respostas },
        { label: "Taxa de resposta", value: taxa, format: "pct" }, { label: "Leads (30 dias)", value: r.leads }, { label: "Leads qualificados", value: r.qualificados }, { label: "Reuniões geradas (30 dias)", value: r.reunioes }];
    }
    case "agendamento": {
      const r = await one(sql`select
        (select count(*) from agendamentos where created_at > now() - interval '30 days')::int as agendamentos,
        (select count(*) from appointments where not is_demo and status = 'AGENDADO' and start_at > now())::int as futuras,
        (select count(*) from appointments where not is_demo and status = 'REALIZADO' and start_at > now() - interval '30 days')::int as realizadas,
        (select count(*) from appointments where not is_demo and status = 'NAO_COMPARECEU' and start_at > now() - interval '30 days')::int as noshow,
        (select round(avg(extract(epoch from (g.created_at - l.entered_at)) / 3600)::numeric, 1) from agendamentos g join leads l on l.id = g.lead_id where g.created_at > now() - interval '90 days' and g.created_at >= l.entered_at)::float as horas`);
      const base = Number(r.realizadas) + Number(r.noshow);
      return [{ label: "Agendamentos (30 dias)", value: r.agendamentos }, { label: "Reuniões futuras", value: r.futuras }, { label: "Reuniões realizadas (30 dias)", value: r.realizadas },
        { label: "No-show (30 dias)", value: r.noshow }, { label: "Comparecimento", value: base ? Math.round((1000 * Number(r.realizadas)) / base) / 10 : null, format: "pct" },
        { label: "Horas entre entrada do lead e agendamento", value: r.horas, hint: "média de 90 dias" }];
    }
    case "closer": {
      const r = await one(sql`select
        (select count(*) from appointments where not is_demo and status = 'REALIZADO' and start_at > now() - interval '30 days')::int as reunioes,
        (select count(*) from leads l join pipeline_stages s on s.id = l.stage_id where not l.is_demo and not l.archived and s.name ilike '%proposta%')::int as propostas,
        (select count(*) from leads where not is_demo and won_at > now() - interval '30 days')::int as vendas,
        (select coalesce(sum(value), 0) from leads where not is_demo and won_at > now() - interval '30 days')::float as receita,
        (select avg(value) from leads where not is_demo and won_at > now() - interval '90 days')::float as ticket,
        (select round(avg(extract(epoch from (won_at - entered_at)) / 86400)::numeric, 1) from leads where not is_demo and won_at > now() - interval '90 days')::float as ciclo,
        (select count(*) from leads where not is_demo and lost_at > now() - interval '90 days')::int as perdas`);
      const conv = Number(r.vendas) + Number(r.perdas) ? Math.round((1000 * Number(r.vendas)) / (Number(r.vendas) + Number(r.perdas))) / 10 : null;
      return [{ label: "Reuniões realizadas (30 dias)", value: r.reunioes }, { label: "Propostas em aberto", value: r.propostas }, { label: "Vendas (30 dias)", value: r.vendas },
        { label: "Receita das vendas (30 dias)", value: r.receita, format: "brl" }, { label: "Ticket médio (90 dias)", value: r.ticket, format: "brl" },
        { label: "Conversão (vendas ÷ vendas + perdas)", value: conv, format: "pct" }, { label: "Ciclo de vendas (dias)", value: r.ciclo }];
    }
    case "gestor_trafego": {
      const r = await one(sql`select count(*)::int as total, count(*) filter (where stage = 'EM_TESTE')::int as teste, count(*) filter (where stage in ('PRE_ESCALA','EM_ESCALA'))::int as escala,
        coalesce(sum(spend), 0)::float as spend, coalesce(sum(leads), 0)::int as leads, coalesce(sum(revenue), 0)::float as receita,
        (select count(*) from leads where not is_demo and ad_platform is not null and entered_at > now() - interval '30 days')::int as leads_crm from ad_creatives`);
      return [{ label: "Criativos registrados", value: r.total }, { label: "Em teste", value: r.teste }, { label: "Pré-escala / escala", value: r.escala },
        { label: "Investimento nos criativos", value: r.spend, format: "brl" }, { label: "CPL dos criativos", value: Number(r.leads) ? Number(r.spend) / Number(r.leads) : null, format: "brl" },
        { label: "ROAS dos criativos", value: Number(r.spend) ? Math.round((100 * Number(r.receita)) / Number(r.spend)) / 100 : null, hint: "receita atribuída ÷ investimento" },
        { label: "Leads de anúncio no CRM (30 dias)", value: r.leads_crm }];
    }
    case "customer_success": {
      const k = await executiveKpis(db);
      return [{ label: "Clientes ativos", value: k.clientes_ativos }, { label: "Em onboarding", value: k.clientes_onboarding }, { label: "Sem contato há 14 dias", value: k.clientes_em_risco },
        { label: "Cancelamentos (90 dias)", value: k.cancelamentos_90d }, { label: "Satisfação", value: null, hint: "ainda não há pesquisa registrada no CRM" }];
    }
    case "financeiro": {
      const k = await executiveKpis(db);
      const r = await one(sql`select coalesce(sum(i.amount), 0)::float as receber from installments i join clients c on c.id = i.client_id where not c.is_demo and i.status in ('PENDENTE','PARCIAL') and i.due_date < now() + interval '30 days'`);
      return [{ label: "Recebido no mês", value: k.faturamento_mes, format: "brl" }, { label: "MRR (clientes ativos)", value: k.mrr, format: "brl" }, { label: "A receber em 30 dias", value: r.receber, format: "brl" },
        { label: "Inadimplência", value: k.inadimplencia, format: "brl" }, { label: "Contratos sem valor", value: k.contratos_sem_valor }, { label: "Despesas e margem", value: null, hint: "o CRM ainda não registra despesas" }];
    }
    case "gestor_projetos": {
      const k = await executiveKpis(db);
      const r = await one(sql`select case when count(*) = 0 then null else round(100.0 * count(*) filter (where due_at is null or completed_at <= due_at) / count(*), 1) end::float as no_prazo
        from tasks where status = 'CONCLUIDA' and completed_at > now() - interval '30 days'`);
      return [{ label: "Tarefas abertas", value: k.tarefas_abertas }, { label: "Atrasadas", value: k.tarefas_atrasadas }, { label: "Concluídas (7 dias)", value: k.tarefas_concluidas_7d },
        { label: "Concluídas no prazo (30 dias)", value: r.no_prazo, format: "pct" }, { label: "Projetos/onboardings em andamento", value: k.projetos_em_andamento }];
    }
    case "social_media": {
      const r = await one(sql`select (select count(*) from approvals where status in ('AGUARDANDO','AJUSTES'))::int as aguardando,
        (select count(*) from tasks t join os_agents a on a.id = t.agent_id where a.key = 'social_media' and t.status <> 'CONCLUIDA')::int as pedidos,
        (select count(*) from tasks t join os_agents a on a.id = t.agent_id where a.key = 'social_media' and t.status = 'CONCLUIDA' and t.completed_at > now() - interval '30 days')::int as entregues`);
      return [{ label: "Peças aguardando o cliente", value: r.aguardando }, { label: "Pedidos de criativo em aberto", value: r.pedidos }, { label: "Entregas (30 dias)", value: r.entregues }];
    }
    case "ceo_humano": {
      const k = await executiveKpis(db);
      return [{ label: "MRR", value: k.mrr, format: "brl", hint: "meta: R$ 90 mil" }, { label: "Clientes ativos", value: k.clientes_ativos, hint: "meta: 30" }, { label: "Vendas (30 dias)", value: k.vendas_30d }, { label: "Aprovações pendentes", value: k.aprovacoes_pendentes }];
    }
  }
  return [];
}

export function fmtKpi(k: Pick<Kpi, "value" | "format">) {
  if (k.value === null || k.value === undefined || Number.isNaN(Number(k.value))) return "sem registro";
  const v = Number(k.value);
  if (k.format === "brl") return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (k.format === "pct") return `${v.toLocaleString("pt-BR")}%`;
  return v.toLocaleString("pt-BR");
}

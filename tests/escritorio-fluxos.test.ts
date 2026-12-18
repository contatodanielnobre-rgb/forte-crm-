/** Escritório v2: fluxos entre departamentos com dados FICTÍCIOS em banco de memória (nunca toca o banco real). */
import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { createTestDb } from "./helpers/db";
import { syncOsCatalog, type OsDb } from "@/lib/os/service";
import { runFlow, runDailySweep, runFlowSafe } from "@/lib/os/flows";
import { loadTeam, loadTeamTasks } from "@/lib/os/team";
import { agentStatus } from "@/lib/os/status";

let db: OsDb; let ceoId: string;
const st: Record<string, string> = {};

async function tasksOf(key: string) {
  const [a] = await db.select().from(s.osAgents).where(eq(s.osAgents.key, key));
  return db.select().from(s.tasks).where(eq(s.tasks.agentId, a.id));
}

beforeAll(async () => {
  ({ db } = await createTestDb());
  const [ceo] = await db.insert(s.users).values({ name: "Daniel Nobre", email: "ceo@teste.local", passwordHash: "x", role: "ADMIN" }).returning();
  await db.insert(s.users).values({ name: "Paula Nobre", email: "paula@teste.local", passwordHash: "x", role: "COMERCIAL" });
  ceoId = ceo.id;
  const stages = [["Novo Lead", 1, false, false, true], ["Qualificação", 2], ["Reunião Agendada", 3], ["Reunião Realizada", 4], ["Proposta Enviada", 5], ["Venda Fechada", 6, true], ["Perdido", 7, false, true]] as const;
  for (const [name, order, isWon = false, isLost = false, isDefault = false] of stages) {
    const [r] = await db.insert(s.pipelineStages).values({ name, order, isWon, isLost, isDefault }).returning();
    st[name] = r.id;
  }
  await syncOsCatalog(db);
});

describe("cadastro do time", () => {
  it("vincula o CEO humano ao usuário dele e NÃO vincula o Closer nem a Paula (IA)", async () => {
    const agents = await db.select().from(s.osAgents);
    const by = (k: string) => agents.find((a) => a.key === k)!;
    expect(by("ceo_humano").userId).toBe(ceoId);
    expect(by("ceo_humano").kind).toBe("HUMANO");
    expect(by("closer").userId).toBeNull();
    expect(by("closer").name).toBe("Daniel Nobre (Closer)");
    expect(by("financeiro").kind).toBe("IA");
    expect(by("financeiro").userId).toBeNull();
    expect(by("social_media").kind).toBe("HUMANO");
    expect(agents.filter((a) => a.inOffice).length).toBe(9);
  });
});

describe("fluxo comercial", () => {
  let leadId: string;
  it("lead novo → tarefa de qualificação para o Vinicios, uma vez só", async () => {
    const [lead] = await db.insert(s.leads).values({ name: "Loja Fictícia Seminovos", stageId: st["Novo Lead"], value: "4000" }).returning();
    leadId = lead.id;
    const r1 = await runFlow(db, { type: "lead.criado", leadId });
    const r2 = await runFlow(db, { type: "lead.criado", leadId });
    expect(r1.tasks).toHaveLength(1);
    expect(r2.skipped).toBe(true);
    const t = await tasksOf("sdr");
    expect(t).toHaveLength(1);
    expect(t[0].title).toMatch(/Qualificar lead/);
    expect(t[0].assigneeId).toBeNull(); // IA: fica na fila do agente
  });
  it("qualificado → Leticia agenda; reunião agendada → Closer prepara", async () => {
    await db.update(s.leads).set({ stageId: st["Qualificação"] }).where(eq(s.leads.id, leadId));
    await runFlow(db, { type: "lead.etapa", leadId, stageId: st["Qualificação"] });
    await runFlow(db, { type: "lead.etapa", leadId, stageId: st["Reunião Agendada"] });
    expect((await tasksOf("agendamento"))[0].title).toMatch(/Agendar reunião/);
    expect((await tasksOf("closer"))[0].title).toMatch(/Preparar reunião/);
  });
  it("venda fechada → Paula (financeiro), Dener (onboarding), Railson (acompanhamento) e aviso ao CEO", async () => {
    const [client] = await db.insert(s.clients).values({ name: "Loja Fictícia Seminovos", leadId, status: "ONBOARDING" }).returning();
    await db.update(s.leads).set({ stageId: st["Venda Fechada"] }).where(eq(s.leads.id, leadId));
    const r = await runFlow(db, { type: "lead.etapa", leadId, stageId: st["Venda Fechada"] });
    expect(r.tasks).toHaveLength(3);
    expect((await tasksOf("financeiro"))[0].title).toMatch(/Lançar contrato/);
    expect((await tasksOf("gestor_projetos"))[0].title).toMatch(/onboarding/);
    expect((await tasksOf("customer_success"))[0].clientId).toBe(client.id);
    const n = await db.select().from(s.notifications).where(eq(s.notifications.userId, ceoId));
    expect(n.some((x) => /Venda fechada/.test(x.title))).toBe(true);
    // cliente novo pelo mesmo caminho não duplica o onboarding
    const again = await runFlow(db, { type: "cliente.criado", clientId: client.id });
    expect(again.skipped).toBe(true);
  });
  it("lead perdido sem motivo → Closer registra o motivo", async () => {
    const [lead] = await db.insert(s.leads).values({ name: "Outra Loja Fictícia", stageId: st["Perdido"] }).returning();
    const r = await runFlow(db, { type: "lead.etapa", leadId: lead.id, stageId: st["Perdido"] });
    expect(r.tasks).toHaveLength(1);
  });
});

describe("fluxo de marketing (criativos)", () => {
  it("Pedro pede criativo → Aninha recebe com notificação? (sem usuário: fica na fila) → entrega → Pedro testa", async () => {
    const [c] = await db.insert(s.adCreatives).values({ name: "Reels oferta fictícia", format: "Vídeo" }).returning();
    const req = await runFlow(db, { type: "criativo.solicitado", clientId: null, brief: "Reels de 15s com oferta", creativeId: c.id });
    expect(req.tasks).toHaveLength(1);
    const [task] = await tasksOf("social_media");
    expect(task.requiresEvidence).toBe(true);
    expect((await db.select().from(s.adCreatives).where(eq(s.adCreatives.id, c.id)))[0].taskId).toBe(task.id);
    await db.update(s.tasks).set({ status: "CONCLUIDA", completedAt: new Date() }).where(eq(s.tasks.id, task.id));
    const done = await runFlow(db, { type: "tarefa.concluida", taskId: task.id });
    expect(done.tasks).toHaveLength(1);
    expect((await tasksOf("gestor_trafego"))[0].title).toMatch(/Subir e testar criativo/);
  });
  it("escalar criativo vira pedido de aprovação do CEO (nível 3), nunca execução", async () => {
    const [c] = await db.insert(s.adCreatives).values({ name: "Carrossel fictício", spend: "300", leads: 12 }).returning();
    await runFlow(db, { type: "criativo.etapa", creativeId: c.id, from: "PRE_ESCALA", to: "EM_ESCALA" });
    await runFlow(db, { type: "criativo.etapa", creativeId: c.id, from: "PRE_ESCALA", to: "EM_ESCALA" });
    const ap = await db.select().from(s.osActionApprovals).where(eq(s.osActionApprovals.actionType, "ALTERAR_ORCAMENTO"));
    expect(ap).toHaveLength(1);
    expect(ap[0].status).toBe("PENDENTE");
  });
});

describe("operação (Dener) e sucesso do cliente (Railson)", () => {
  it("varredura diária: cobra atrasos uma vez, aciona Railson para cliente sem contato e gera o relatório do dia", async () => {
    const [c] = await db.insert(s.clients).values({ name: "Cliente Fictício Sem Contato", status: "ATIVO" }).returning();
    await db.insert(s.tasks).values({ title: "Tarefa fictícia atrasada", assigneeId: ceoId, dueAt: new Date(Date.now() - 86_400_000) });
    const a = await runDailySweep(db);
    const b = await runDailySweep(db);
    expect(a.atrasadas).toBeGreaterThan(0);
    expect(a.relatorio).toBe(true);
    expect(b.relatorio).toBe(false);
    const cs = await db.select().from(s.tasks).where(and(eq(s.tasks.clientId, c.id), eq(s.tasks.source, "forte_os")));
    expect(cs.filter((t) => /acompanhamento/.test(t.title))).toHaveLength(1);
    const alerts = await db.select().from(s.notifications).where(eq(s.notifications.title, "Tarefa atrasada: Tarefa fictícia atrasada"));
    expect(alerts).toHaveLength(1);
  });
  it("tarefas das rotinas do Claude ('Claude · Tráfego') caem no agente certo pelo gatilho do banco", async () => {
    const [t] = await db.insert(s.tasks).values({ title: "Resumo fictício", category: "Claude · Tráfego", assigneeId: ceoId, source: "kanban" }).returning();
    const [pedro] = await db.select().from(s.osAgents).where(eq(s.osAgents.key, "gestor_trafego"));
    expect(t.agentId).toBe(pedro.id);
    expect(t.departmentId).toBe(pedro.departmentId);
  });
  it("erro num fluxo não derruba a ação e fica registrado como falha", async () => {
    const r = await runFlowSafe({ ...db, insert: () => { throw new Error("banco fora"); }, select: () => { throw new Error("banco fora"); } } as unknown as OsDb, { type: "lead.criado", leadId: "x" });
    expect(r.skipped).toBe(true);
  });
});

describe("status real dos agentes", () => {
  it("painel do time usa só registros: Pedro com tarefa aberta, Vinicios aguardando o CEO", async () => {
    await db.insert(s.tasks).values({ title: "Aprovar abordagem: Loja Fictícia", category: "Claude · Prospecção", assigneeId: ceoId, source: "kanban" });
    const team = await loadTeam(db);
    expect(team).toHaveLength(9);
    const vin = team.find((m) => m.key === "sdr")!;
    expect(vin.stats.waiting).toBeGreaterThan(0);
    const tasks = await loadTeamTasks(db, "gestor_trafego");
    expect(tasks.length).toBeGreaterThan(0);
  });
  it("regras do status", () => {
    const base = { osStatus: "ATIVO" as const, kind: "IA" as const, open: 0, inProgress: 0, overdue: 0, doneToday: 0, waiting: 0, blocked: 0, failures24h: 0, running: 0, lastActivityAt: null };
    expect(agentStatus({ ...base, osStatus: "INATIVO" })).toBe("INATIVO");
    expect(agentStatus({ ...base, failures24h: 1 })).toBe("BLOQUEADO");
    expect(agentStatus({ ...base, running: 1 })).toBe("TRABALHANDO");
    expect(agentStatus({ ...base, lastActivityAt: new Date().toISOString() })).toBe("TRABALHANDO");
    expect(agentStatus({ ...base, lastActivityAt: new Date(Date.now() - 3_600_000).toISOString(), waiting: 2 })).toBe("AGUARDANDO");
    expect(agentStatus({ ...base, open: 3 })).toBe("DISPONIVEL");
    expect(agentStatus({ ...base, doneToday: 2 })).toBe("CONCLUIDO");
    expect(agentStatus({ ...base, kind: "HUMANO", osStatus: "INATIVO", open: 1 })).toBe("DISPONIVEL");
  });
});

describe("indicadores (SQL comum, sem IA)", () => {
  it("painel executivo e painéis por agente rodam no banco e não inventam números", async () => {
    const { executiveKpis, agentKpis, fmtKpi } = await import("@/lib/os/kpis");
    const k = await executiveKpis(db);
    expect(k.vendas_30d).toBeGreaterThanOrEqual(0);
    for (const key of ["sdr", "agendamento", "closer", "gestor_trafego", "customer_success", "financeiro", "gestor_projetos", "social_media", "ceo_humano"]) {
      const list = await agentKpis(db, key);
      expect(list.length, key).toBeGreaterThan(0);
    }
    expect(fmtKpi({ value: null })).toBe("sem registro");
    expect(fmtKpi({ value: 1500, format: "brl" })).toMatch(/1\.500/);
  });
});

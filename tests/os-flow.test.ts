/** Fluxo ponta a ponta com dados FICTÍCIOS, em banco de memória: CEO pede uma campanha e ela percorre os departamentos. */
import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { createTestDb } from "./helpers/db";
import { syncOsCatalog, createRequest, addTask, startTask, attachEvidence, completeTask, requestActionApproval, decideActionApproval, markApprovalExecuted, startAgentRun, finishAgentRun, setAgentStatus, comment, type OsDb } from "@/lib/os/service";

let db: OsDb; let ceoId: string; let gestorId: string; let clientId: string;

beforeAll(async () => {
  ({ db } = await createTestDb());
  const [ceo] = await db.insert(s.users).values({ name: "CEO Teste", email: "ceo@teste.local", passwordHash: "x", role: "ADMIN" }).returning();
  const [g] = await db.insert(s.users).values({ name: "Gestor Teste", email: "gestor@teste.local", passwordHash: "x", role: "GESTOR" }).returning();
  const [c] = await db.insert(s.clients).values({ name: "Cliente Fictício Ltda", isDemo: true }).returning();
  ceoId = ceo.id; gestorId = g.id; clientId = c.id;
});

describe("Forte OS — fluxo entre departamentos (cliente fictício)", () => {
  it("sincroniza o catálogo sem duplicar e sem sobrescrever status", async () => {
    expect(await syncOsCatalog(db)).toEqual({ departments: 14, agents: 15 });
    await setAgentStatus(db, "copywriter", "ATIVO", { userId: ceoId, role: "ADMIN" });
    await syncOsCatalog(db);
    expect((await db.select().from(s.osDepartments)).length).toBe(14);
    const agents = await db.select().from(s.osAgents);
    expect(agents.length).toBe(15);
    expect(agents.find((a) => a.key === "copywriter")!.status).toBe("ATIVO");
    // v2: time atual (9) entra ATIVO; reserva (6) inativa, menos o copywriter ativado acima
    expect(agents.filter((a) => a.status === "INATIVO").length).toBe(5);
  });

  it("só o CEO ativa agentes", async () => {
    await expect(setAgentStatus(db, "designer", "ATIVO", { userId: gestorId, role: "GESTOR" })).rejects.toThrow(/CEO/);
  });

  it("campanha: demanda → tarefas com dependência → evidência → aprovação → conclusão", async () => {
    const ceo = { userId: ceoId, role: "ADMIN" };
    const req = await createRequest(db, { title: "Campanha de verão — Cliente Fictício", kind: "campanha", ownerDepartmentKey: "estrategia", clientId, priority: "ALTA" }, ceo);
    expect(req.status).toBe("NOVA");

    const estrategia = await addTask(db, { requestId: req.id, title: "Definir oferta e público", departmentKey: "estrategia", agentKey: "diretor_estrategia", clientId }, ceo);
    const copy = await addTask(db, { requestId: req.id, title: "Roteiros e copy dos anúncios", departmentKey: "copy", agentKey: "copywriter", clientId, dependsOn: [estrategia.id] }, ceo);
    const trafego = await addTask(db, { requestId: req.id, title: "Estruturar campanha (rascunho)", departmentKey: "trafego", agentKey: "gestor_trafego", clientId, dependsOn: [copy.id] }, ceo);
    expect((await db.select().from(s.osRequests).where(eq(s.osRequests.id, req.id)))[0].status).toBe("EM_EXECUCAO");

    // agente de outro departamento não pode ser escalado
    await expect(addTask(db, { requestId: req.id, title: "x", departmentKey: "copy", agentKey: "designer" }, ceo)).rejects.toThrow(/não pertence/);
    // ciclo é recusado
    const { addDependency } = await import("@/lib/os/service");
    await expect(addDependency(db, estrategia.id, trafego.id, ceo)).rejects.toThrow(/ciclo/);

    // copy não começa antes da estratégia
    await expect(startTask(db, copy.id, ceo)).rejects.toThrow(/anteriores/);
    // estratégia não conclui sem evidência
    await expect(completeTask(db, estrategia.id, ceo)).rejects.toThrow(/evidência/);
    await attachEvidence(db, estrategia.id, [{ type: "texto", ref: "Oferta: plano anual com bônus; público 30–45 anos" }], ceo);
    await completeTask(db, estrategia.id, ceo);

    await startTask(db, copy.id, ceo);
    await attachEvidence(db, copy.id, [{ type: "link", ref: "https://exemplo.local/roteiros-v1" }], ceo);
    await completeTask(db, copy.id, ceo);
    await comment(db, "task", copy.id, "Roteiros aprovados internamente.", ceo);

    // tráfego pede aprovação para publicar: a demanda espera o CEO
    const [trafAgent] = await db.select().from(s.osAgents).where(eq(s.osAgents.key, "gestor_trafego"));
    const appr = await requestActionApproval(db, { actionType: "PUBLICAR_CAMPANHA", title: "Publicar campanha de verão", requestId: req.id, taskId: trafego.id, clientId, payload: { orcamentoDiario: 50 } }, { agentId: trafAgent.id });
    expect((await db.select().from(s.osRequests).where(eq(s.osRequests.id, req.id)))[0].status).toBe("AGUARDANDO_APROVACAO");
    await expect(markApprovalExecuted(db, appr.id, { agentId: trafAgent.id })).rejects.toThrow(/aprovação/);
    await expect(decideActionApproval(db, appr.id, true, { userId: gestorId, role: "GESTOR" })).rejects.toThrow(/CEO/);
    await decideActionApproval(db, appr.id, true, { userId: ceoId, role: "ADMIN" }, "Pode publicar.");
    await expect(decideActionApproval(db, appr.id, false, { userId: ceoId, role: "ADMIN" })).rejects.toThrow(/já está/);
    await markApprovalExecuted(db, appr.id, { agentId: trafAgent.id }, { campanhaId: "ficticia-123" });

    await startTask(db, trafego.id, ceo);
    await attachEvidence(db, trafego.id, [{ type: "registro", ref: "campanha:ficticia-123" }], ceo);
    await completeTask(db, trafego.id, ceo);

    const [final] = await db.select().from(s.osRequests).where(eq(s.osRequests.id, req.id));
    expect(final.status).toBe("CONCLUIDA");
    expect(final.closedAt).toBeTruthy();

    const events = await db.select().from(s.osEvents);
    expect(events.filter((e) => e.kind === "evidencia").length).toBe(3);
    expect(events.some((e) => e.kind === "aprovacao")).toBe(true);
    expect(events.some((e) => e.kind === "comentario")).toBe(true);
  });

  it("execução de agente registra tokens e custo, e respeita teto diário", async () => {
    await expect(startAgentRun(db, { agentKey: "designer" }, { userId: ceoId })).rejects.toThrow(/INATIVO/);
    const run = await startAgentRun(db, { agentKey: "copywriter", clientId }, { userId: ceoId });
    const done = await finishAgentRun(db, run.id, { ok: true, model: "claude-opus-5-5", inputTokens: 100_000, outputTokens: 50_000, output: { texto: "roteiro" } });
    expect(Number(done.costUsd)).toBeCloseTo(1.4); // 0,1M×4 + 0,05M×20
    const run2 = await startAgentRun(db, { agentKey: "copywriter" }, { userId: ceoId });
    await finishAgentRun(db, run2.id, { ok: false, error: "timeout", model: "claude-opus-5-5", inputTokens: 400_000, outputTokens: 0 });
    // gasto do dia 1,4 + 1,6 = 3,0 = teto do copywriter (US$ 3)
    await expect(startAgentRun(db, { agentKey: "copywriter" }, { userId: ceoId })).rejects.toThrow(/Teto/);
    const failures = await db.select().from(s.osEvents).where(eq(s.osEvents.kind, "falha"));
    expect(failures.length).toBe(1);
  });
});

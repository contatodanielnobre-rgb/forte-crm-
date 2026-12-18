"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, t } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { decideActionApproval, logEvent, setAgentStatus, type OsDb } from "@/lib/os/service";
import { emitFlow } from "@/lib/os/hooks";

const osDb = db as unknown as OsDb;
const reval = (key?: string) => { revalidatePath("/forte-os"); revalidatePath("/escritorio"); if (key) revalidatePath(`/forte-os/agentes/${key}`); };

/** Nível 3: só o CEO (ADMIN) decide. O serviço recusa qualquer outro papel. */
export async function decideApproval(approvalId: string, approve: boolean, note?: string) {
  const user = await requireUser();
  await decideActionApproval(osDb, approvalId, approve, { userId: user.id, role: user.role }, note?.trim() || undefined);
  await audit(user.id, approve ? "approve" : "reject", "os_approval", approvalId, `${approve ? "Aprovou" : "Rejeitou"} pedido de ação crítica`);
  reval();
}

export async function setAgentActive(agentKey: string, status: "ATIVO" | "PAUSADO" | "INATIVO") {
  const user = await requireUser();
  await setAgentStatus(osDb, agentKey, status, { userId: user.id, role: user.role });
  await audit(user.id, "status", "os_agent", agentKey, `Agente ${agentKey} → ${status}`);
  reval(agentKey);
}

/** Atualiza tarefa de um agente: gestão (ADMIN/GESTOR) ou o próprio profissional vinculado ao perfil. */
export async function moveAgentTask(agentKey: string, taskId: string, status: "PENDENTE" | "EM_ANDAMENTO" | "CONCLUIDA", note?: string) {
  const user = await requireUser();
  const [a] = await db.select().from(t.osAgents).where(eq(t.osAgents.key, agentKey));
  if (!a) throw new Error("Agente não encontrado.");
  if (!can(user.role, "os.view") && a.userId !== user.id) throw new Error("Você não pode alterar tarefas deste perfil.");
  const [task] = await db.select().from(t.tasks).where(and(eq(t.tasks.id, taskId), eq(t.tasks.agentId, a.id)));
  if (!task) throw new Error("Tarefa não encontrada.");
  if (status === "CONCLUIDA" && task.requiresEvidence && !(task.evidence?.length) && !note?.trim()) throw new Error("Esta tarefa exige evidência: descreva a entrega ou cole o link.");
  const evidence = note?.trim() ? [...(task.evidence ?? []), { type: /^https?:\/\//.test(note.trim()) ? ("link" as const) : ("texto" as const), ref: note.trim(), at: new Date().toISOString(), by: user.id }] : task.evidence;
  await db.update(t.tasks).set({ status, completedAt: status === "CONCLUIDA" ? new Date() : null, evidence: evidence as never, updatedAt: new Date() }).where(eq(t.tasks.id, taskId));
  await logEvent(osDb, { entityType: "task", entityId: taskId, kind: "status", actor: { userId: user.id, agentId: a.id }, body: note?.trim() || undefined, data: { from: task.status, to: status } });
  if (status === "CONCLUIDA") await emitFlow({ type: "tarefa.concluida", taskId }, { userId: user.id });
  reval(agentKey);
}

// versões para formulário (botões da tela, sem JavaScript no navegador)
export async function moveAgentTaskForm(agentKey: string, taskId: string, status: "PENDENTE" | "EM_ANDAMENTO" | "CONCLUIDA", fd: FormData) {
  await moveAgentTask(agentKey, taskId, status, String(fd.get("nota") ?? ""));
}
export async function decideApprovalForm(approvalId: string, approve: boolean, fd: FormData) {
  await decideApproval(approvalId, approve, String(fd.get("nota") ?? ""));
}
export async function setAgentActiveForm(agentKey: string, status: "ATIVO" | "PAUSADO" | "INATIVO") {
  await setAgentActive(agentKey, status);
}

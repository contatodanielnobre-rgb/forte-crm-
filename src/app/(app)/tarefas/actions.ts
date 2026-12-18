"use server";
import { emitFlow } from "@/lib/os/hooks";
import { revalidatePath } from "next/cache";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, t } from "@/db";
import { requireUser } from "@/lib/auth";
import { createId } from "@/lib/id";

export type TaskStatus = "PENDENTE" | "EM_ANDAMENTO" | "CONCLUIDA";

export interface KanbanTask {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  category: string;
  priority: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA";
  dueAt: string | null;
  position: number;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  createdAt: string;
}

// ─── Listar tarefas do usuário logado (source = kanban) ───
export async function listKanbanTasks(): Promise<KanbanTask[]> {
  const user = await requireUser();

  const rows = await db
    .select({
      id: t.tasks.id,
      title: t.tasks.title,
      description: t.tasks.description,
      status: t.tasks.status,
      category: t.tasks.category,
      priority: t.tasks.priority,
      dueAt: t.tasks.dueAt,
      position: t.tasks.position,
      createdAt: t.tasks.createdAt,
      assigneeId: t.tasks.assigneeId,
      assigneeName: t.users.name,
      assigneeAvatar: t.users.avatarUrl,
    })
    .from(t.tasks)
    .leftJoin(t.users, eq(t.tasks.assigneeId, t.users.id))
    .where(
      and(
        eq(t.tasks.source, "kanban"),
        isNull(t.tasks.clientId),
        isNull(t.tasks.leadId),
        // se não for admin/gestor, mostrar apenas as próprias tarefas
        // (admin vê todas por padrão — pode filtrar no front depois)
        eq(t.tasks.assigneeId, user.id)
      )
    )
    .orderBy(asc(t.tasks.position), asc(t.tasks.createdAt));

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    status: r.status as TaskStatus,
    category: r.category ?? "geral",
    priority: r.priority as KanbanTask["priority"],
    dueAt: r.dueAt ? r.dueAt.toISOString() : null,
    position: r.position,
    createdAt: r.createdAt.toISOString(),
    assignee: r.assigneeId
      ? { id: r.assigneeId, name: r.assigneeName!, avatarUrl: r.assigneeAvatar }
      : null,
  }));
}

// ─── Criar tarefa ───
export async function createKanbanTask(data: {
  title: string;
  description?: string;
  category: string;
  priority: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA";
  dueAt?: string;
}) {
  const user = await requireUser();
  if (!data.title.trim()) throw new Error("Título obrigatório");

  // posição = último + 1 na coluna PENDENTE
  const rows = await db
    .select({ position: t.tasks.position })
    .from(t.tasks)
    .where(and(eq(t.tasks.source, "kanban"), eq(t.tasks.status, "PENDENTE"), eq(t.tasks.assigneeId, user.id)))
    .orderBy(asc(t.tasks.position));

  const nextPos = rows.length > 0 ? rows[rows.length - 1].position + 1 : 0;

  await db.insert(t.tasks).values({
    id: createId(),
    title: data.title.trim(),
    description: data.description?.trim() || null,
    category: data.category || "geral",
    priority: data.priority,
    dueAt: data.dueAt ? new Date(data.dueAt) : null,
    status: "PENDENTE",
    source: "kanban",
    position: nextPos,
    assigneeId: user.id,
  });

  revalidatePath("/tarefas");
}

// ─── Mover tarefa entre colunas ───
export async function moveKanbanTask(taskId: string, status: TaskStatus) {
  const user = await requireUser();

  const completedAt = status === "CONCLUIDA" ? new Date() : null;

  await db
    .update(t.tasks)
    .set({ status, completedAt, updatedAt: new Date() })
    .where(and(eq(t.tasks.id, taskId), eq(t.tasks.assigneeId, user.id), eq(t.tasks.source, "kanban")));
  if (status === "CONCLUIDA") await emitFlow({ type: "tarefa.concluida", taskId }, { userId: user.id });

  revalidatePath("/tarefas");
}

// ─── Atualizar tarefa ───
export async function updateKanbanTask(
  taskId: string,
  data: {
    title?: string;
    description?: string;
    category?: string;
    priority?: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA";
    dueAt?: string | null;
  }
) {
  const user = await requireUser();

  await db
    .update(t.tasks)
    .set({
      ...(data.title !== undefined && { title: data.title.trim() }),
      ...(data.description !== undefined && { description: data.description?.trim() || null }),
      ...(data.category !== undefined && { category: data.category }),
      ...(data.priority !== undefined && { priority: data.priority }),
      ...(data.dueAt !== undefined && { dueAt: data.dueAt ? new Date(data.dueAt) : null }),
      updatedAt: new Date(),
    })
    .where(and(eq(t.tasks.id, taskId), eq(t.tasks.assigneeId, user.id), eq(t.tasks.source, "kanban")));

  revalidatePath("/tarefas");
}

// ─── Excluir tarefa ───
export async function deleteKanbanTask(taskId: string) {
  const user = await requireUser();

  await db
    .delete(t.tasks)
    .where(and(eq(t.tasks.id, taskId), eq(t.tasks.assigneeId, user.id), eq(t.tasks.source, "kanban")));

  revalidatePath("/tarefas");
}

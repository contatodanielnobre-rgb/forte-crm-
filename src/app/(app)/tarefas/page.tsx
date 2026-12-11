import { listKanbanTasks } from "./actions";
import { KanbanBoard } from "./kanban-board";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Organizador de Tarefas · FORTE CRM" };

export default async function TarefasPage() {
  await requireUser();
  const tasks = await listKanbanTasks();
  return <KanbanBoard initialTasks={tasks} />;
}

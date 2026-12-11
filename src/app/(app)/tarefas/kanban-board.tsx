"use client";
import { useState, useTransition, useOptimistic } from "react";
import { Plus, GripVertical, Calendar, Flag, Tag, Pencil, Trash2, X, Check, AlertTriangle, ArrowUp, ArrowRight, Minus, Loader2, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  createKanbanTask,
  moveKanbanTask,
  updateKanbanTask,
  deleteKanbanTask,
  type KanbanTask,
  type TaskStatus,
} from "./actions";

// ── Constantes ──────────────────────────────────────────────
const COLUMNS: { key: TaskStatus; label: string; color: string; bg: string }[] = [
  { key: "PENDENTE",    label: "A Fazer",  color: "text-zinc-400", bg: "bg-zinc-800/60" },
  { key: "EM_ANDAMENTO", label: "Fazendo", color: "text-blue-400",  bg: "bg-blue-950/40" },
  { key: "CONCLUIDA",  label: "Feito",    color: "text-emerald-400", bg: "bg-emerald-950/30" },
];

const CATEGORIES = ["geral", "comercial", "marketing", "operacional", "financeiro", "conteúdo", "reunião", "pessoal"];

const PRIORITY_META = {
  URGENTE: { label: "Urgente", color: "text-red-400",    bg: "bg-red-900/30",    icon: AlertTriangle },
  ALTA:    { label: "Alta",    color: "text-orange-400", bg: "bg-orange-900/30", icon: ArrowUp },
  MEDIA:   { label: "Média",   color: "text-yellow-400", bg: "bg-yellow-900/20", icon: ArrowRight },
  BAIXA:   { label: "Baixa",   color: "text-zinc-400",   bg: "bg-zinc-800/40",   icon: Minus },
};

function formatDate(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const diff = (target.getTime() - today.getTime()) / 86400000;
  if (diff < 0) return { label: "Atrasada", cls: "text-red-400" };
  if (diff === 0) return { label: "Hoje", cls: "text-yellow-400" };
  if (diff === 1) return { label: "Amanhã", cls: "text-blue-400" };
  return {
    label: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }),
    cls: "text-zinc-400",
  };
}

// ── Modal de criação / edição ────────────────────────────────
function TaskModal({
  initial,
  onClose,
  onSave,
}: {
  initial?: KanbanTask;
  onClose: () => void;
  onSave: (data: {
    title: string;
    description?: string;
    category: string;
    priority: KanbanTask["priority"];
    dueAt?: string;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [category, setCategory] = useState(initial?.category ?? "geral");
  const [priority, setPriority] = useState<KanbanTask["priority"]>(initial?.priority ?? "MEDIA");
  const [dueAt, setDueAt] = useState(initial?.dueAt ? initial.dueAt.slice(0, 10) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) { setError("Título obrigatório"); return; }
    setSaving(true);
    setError("");
    try {
      await onSave({ title, description: description || undefined, category, priority, dueAt: dueAt || undefined });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-[#111113] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/5">
          <h2 className="font-semibold text-white">{initial ? "Editar tarefa" : "Nova tarefa"}</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white transition"><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Título */}
          <div>
            <label className="text-xs text-white/50 mb-1 block">Título *</label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="O que precisa ser feito?"
              className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-brand transition"
            />
          </div>

          {/* Descrição */}
          <div>
            <label className="text-xs text-white/50 mb-1 block">Descrição</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalhes opcionais..."
              rows={3}
              className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-brand transition resize-none"
            />
          </div>

          {/* Categoria + Prioridade */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-white/50 mb-1 block">Categoria</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-brand transition capitalize"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} className="bg-zinc-900 capitalize">{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-white/50 mb-1 block">Prioridade</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as KanbanTask["priority"])}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-brand transition"
              >
                {Object.entries(PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k} className="bg-zinc-900">{v.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Prazo */}
          <div>
            <label className="text-xs text-white/50 mb-1 block">Prazo</label>
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-brand transition"
            />
          </div>

          {error && <p className="text-red-400 text-xs">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="flex-1 py-2 rounded-lg border border-white/10 text-sm text-white/60 hover:text-white hover:border-white/20 transition">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2 rounded-lg bg-brand text-white text-sm font-medium hover:bg-brand/90 transition disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {initial ? "Salvar" : "Criar tarefa"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Card de tarefa ───────────────────────────────────────────
function TaskCard({
  task,
  onEdit,
  onDelete,
  onMove,
}: {
  task: KanbanTask;
  onEdit: (task: KanbanTask) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
}) {
  const [pending, startTransition] = useTransition();
  const pm = PRIORITY_META[task.priority];
  const PriorityIcon = pm.icon;
  const dateInfo = formatDate(task.dueAt);

  const nextStatus: Partial<Record<TaskStatus, TaskStatus>> = {
    PENDENTE: "EM_ANDAMENTO",
    EM_ANDAMENTO: "CONCLUIDA",
  };
  const prevStatus: Partial<Record<TaskStatus, TaskStatus>> = {
    EM_ANDAMENTO: "PENDENTE",
    CONCLUIDA: "EM_ANDAMENTO",
  };

  return (
    <div className={cn("group bg-[#1a1a1e] border border-white/5 rounded-xl p-4 hover:border-white/15 transition-all", pending && "opacity-60")}>
      {/* header do card */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <p className={cn("text-sm font-medium text-white leading-snug flex-1", task.status === "CONCLUIDA" && "line-through text-white/40")}>
          {task.title}
        </p>
        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
          <button onClick={() => onEdit(task)} className="p-1 rounded hover:bg-white/10 text-white/50 hover:text-white transition" title="Editar">
            <Pencil size={13} />
          </button>
          <button onClick={() => onDelete(task.id)} className="p-1 rounded hover:bg-red-900/40 text-white/50 hover:text-red-400 transition" title="Excluir">
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* descrição */}
      {task.description && (
        <p className="text-xs text-white/40 mb-3 leading-relaxed line-clamp-2">{task.description}</p>
      )}

      {/* tags */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        <span className={cn("inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border", pm.bg, pm.color, "border-current/20")}>
          <PriorityIcon size={10} /> {pm.label}
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/5 text-white/50 border border-white/10 capitalize">
          <Tag size={10} /> {task.category}
        </span>
        {dateInfo && (
          <span className={cn("inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/30 border border-white/10", dateInfo.cls)}>
            <Calendar size={10} /> {dateInfo.label}
          </span>
        )}
      </div>

      {/* mover entre colunas */}
      <div className="flex gap-1.5 pt-1 border-t border-white/5">
        {prevStatus[task.status] && (
          <button
            disabled={pending}
            onClick={() => startTransition(() => onMove(task.id, prevStatus[task.status]!))}
            className="flex-1 text-[10px] text-white/40 hover:text-white/80 py-1 rounded hover:bg-white/5 transition"
          >
            ← {COLUMNS.find(c => c.key === prevStatus[task.status])?.label}
          </button>
        )}
        {nextStatus[task.status] && (
          <button
            disabled={pending}
            onClick={() => startTransition(() => onMove(task.id, nextStatus[task.status]!))}
            className="flex-1 text-[10px] font-medium text-brand hover:text-white py-1 rounded hover:bg-brand/20 transition"
          >
            {COLUMNS.find(c => c.key === nextStatus[task.status])?.label} →
          </button>
        )}
      </div>
    </div>
  );
}

// ── Coluna ───────────────────────────────────────────────────
function KanbanColumn({
  col,
  tasks,
  onAdd,
  onEdit,
  onDelete,
  onMove,
}: {
  col: (typeof COLUMNS)[number];
  tasks: KanbanTask[];
  onAdd: () => void;
  onEdit: (t: KanbanTask) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
}) {
  return (
    <div className="flex flex-col min-w-[300px] flex-1">
      {/* header */}
      <div className={cn("flex items-center justify-between px-4 py-3 rounded-xl mb-3", col.bg)}>
        <div className="flex items-center gap-2">
          <span className={cn("w-2 h-2 rounded-full bg-current", col.color)} />
          <span className={cn("text-sm font-semibold", col.color)}>{col.label}</span>
          <span className="text-xs text-white/30 bg-white/5 px-2 py-0.5 rounded-full">{tasks.length}</span>
        </div>
        {col.key === "PENDENTE" && (
          <button
            onClick={onAdd}
            className="text-white/40 hover:text-white transition rounded-lg p-1 hover:bg-white/10"
            title="Nova tarefa"
          >
            <Plus size={16} />
          </button>
        )}
      </div>

      {/* cards */}
      <div className="flex flex-col gap-2 flex-1">
        {tasks.length === 0 && (
          <div className="text-center py-8 text-white/20 text-xs">
            {col.key === "PENDENTE" ? (
              <div className="space-y-2">
                <ClipboardList size={28} className="mx-auto opacity-30" />
                <p>Nenhuma tarefa ainda</p>
                <button onClick={onAdd} className="text-brand hover:underline">+ Adicionar tarefa</button>
              </div>
            ) : (
              <p>Nenhuma tarefa aqui</p>
            )}
          </div>
        )}
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} onEdit={onEdit} onDelete={onDelete} onMove={onMove} />
        ))}
      </div>
    </div>
  );
}

// ── Board principal ──────────────────────────────────────────
export function KanbanBoard({ initialTasks }: { initialTasks: KanbanTask[] }) {
  const [tasks, setTasks] = useState<KanbanTask[]>(initialTasks);
  const [modal, setModal] = useState<"create" | "edit" | null>(null);
  const [editTarget, setEditTarget] = useState<KanbanTask | null>(null);
  const [, startTransition] = useTransition();

  const byStatus = (status: TaskStatus) => tasks.filter((t) => t.status === status);

  async function handleCreate(data: Parameters<typeof createKanbanTask>[0]) {
    await createKanbanTask(data);
    // Refresh otimista: adiciona localmente
    const fake: KanbanTask = {
      id: Math.random().toString(),
      title: data.title,
      description: data.description ?? null,
      category: data.category,
      priority: data.priority,
      dueAt: data.dueAt ? new Date(data.dueAt).toISOString() : null,
      status: "PENDENTE",
      position: tasks.filter((t) => t.status === "PENDENTE").length,
      assignee: null,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [...prev, fake]);
    // revalida em background pelo Next.js (revalidatePath no server action)
  }

  async function handleEdit(data: Parameters<typeof createKanbanTask>[0]) {
    if (!editTarget) return;
    await updateKanbanTask(editTarget.id, data);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === editTarget.id
          ? { ...t, ...data, dueAt: data.dueAt ? new Date(data.dueAt).toISOString() : null }
          : t
      )
    );
  }

  function handleDelete(id: string) {
    if (!confirm("Excluir esta tarefa?")) return;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startTransition(() => deleteKanbanTask(id));
  }

  function handleMove(id: string, status: TaskStatus) {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, status, completedAt: status === "CONCLUIDA" ? new Date().toISOString() : null } : t
      )
    );
    startTransition(() => moveKanbanTask(id, status));
  }

  // resumo rápido
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "CONCLUIDA").length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="flex flex-col h-full">
      {/* Topo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 px-1">
        <div>
          <h1 className="text-xl font-bold text-white">Organizador de Tarefas</h1>
          <p className="text-sm text-white/40 mt-0.5">
            {total === 0 ? "Nenhuma tarefa" : `${done} de ${total} concluída${done !== 1 ? "s" : ""} · ${pct}% feito`}
          </p>
          {total > 0 && (
            <div className="mt-2 h-1 w-48 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <button
          onClick={() => { setEditTarget(null); setModal("create"); }}
          className="flex items-center gap-2 bg-brand hover:bg-brand/90 text-white px-4 py-2 rounded-xl text-sm font-medium transition shrink-0"
        >
          <Plus size={16} /> Nova tarefa
        </button>
      </div>

      {/* Kanban */}
      <div className="flex gap-4 overflow-x-auto pb-4 flex-1">
        {COLUMNS.map((col) => (
          <KanbanColumn
            key={col.key}
            col={col}
            tasks={byStatus(col.key)}
            onAdd={() => { setEditTarget(null); setModal("create"); }}
            onEdit={(t) => { setEditTarget(t); setModal("edit"); }}
            onDelete={handleDelete}
            onMove={handleMove}
          />
        ))}
      </div>

      {/* Modais */}
      {modal === "create" && (
        <TaskModal onClose={() => setModal(null)} onSave={handleCreate} />
      )}
      {modal === "edit" && editTarget && (
        <TaskModal initial={editTarget} onClose={() => setModal(null)} onSave={handleEdit} />
      )}
    </div>
  );
}

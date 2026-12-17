"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addDays, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus, Pencil, CalendarDays, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtTime, toInputDateTime, toInputDate } from "@/lib/format";
import { Modal, Field, SubmitButton, Badge } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { MeetingRow, type ApptRow } from "@/components/meeting-row";
import { useToast } from "@/components/toast";
import { createAppointment, updateAppointment, moveAppointment } from "./actions";

type A = ApptRow & { startAt: Date | string; ownerId?: string | null; clientId?: string | null; leadId?: string | null; typeId?: string | null; owner: { id: string; name: string } | null; client: { id: string; name: string } | null; lead: { id: string; name: string } | null };
type Opt = { id: string; name: string };
export type ChatTaskChip = { id: string; title: string; type: string; status: string; runAt: string; conversationId: string | null; lead: { name: string } | null; client: { name: string } | null; assignee: { name: string } | null };
type Props = { chatTasks?: ChatTaskChip[]; view: "dia" | "semana" | "mes"; date: string; prev: string; next: string; appts: A[]; users: Opt[]; types: (Opt & { color: string })[]; clients: Opt[]; leads: Opt[]; canAssign: boolean; currentUserId: string; selectedUser: string };
const ST_COLOR: Record<string, string> = { REALIZADO: "opacity-60", CANCELADO: "opacity-40 line-through", NAO_COMPARECEU: "opacity-50" };

export function Calendar(p: Props) {
  const router = useRouter();
  const date = new Date(p.date);
  // Arrastar e soltar: posição otimista até o servidor confirmar
  const toast = useToast();
  const [moved, setMoved] = React.useState<Record<string, Date>>({});
  React.useEffect(() => { setMoved({}); }, [p.appts]);
  const appts = p.appts.map((a) => ({ ...a, startAt: moved[a.id] ?? new Date(a.startAt) }));
  const onMove = async (id: string, to: Date) => {
    const a = appts.find((x) => x.id === id);
    if (!a || +a.startAt === +to) return;
    setMoved((m) => ({ ...m, [id]: to }));
    try {
      await moveAppointment(id, to.toISOString());
      toast.push(`"${a.title}" movido para ${format(to, "EEE dd/MM 'às' HH:mm", { locale: ptBR })}.`);
      router.refresh();
    } catch (e) {
      setMoved((m) => { const n = { ...m }; delete n[id]; return n; });
      toast.push((e as Error).message, "error");
    }
  };
  const [editing, setEditing] = React.useState<A | null | "new">(null);
  const [newDefault, setNewDefault] = React.useState<Date>(new Date());
  const go = (d: string, v = p.view, u = p.selectedUser) => router.push(`/agenda?v=${v}&d=${toInputDate(d)}${u ? `&u=${u}` : ""}`);
  const openNew = (d: Date) => { setNewDefault(d); setEditing("new"); };
  const title = p.view === "mes" ? format(date, "MMMM 'de' yyyy", { locale: ptBR }) : p.view === "semana" ? `${format(startOfWeek(date), "dd MMM", { locale: ptBR })} – ${format(endOfWeek(date), "dd MMM yyyy", { locale: ptBR })}` : format(date, "EEEE, dd 'de' MMMM", { locale: ptBR });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1"><button onClick={() => go(p.prev)} className="btn-secondary btn-icon"><ChevronLeft size={16} /></button><button onClick={() => go(new Date().toISOString())} className="btn-secondary btn-sm">Hoje</button><button onClick={() => go(p.next)} className="btn-secondary btn-icon"><ChevronRight size={16} /></button></div>
        <p className="font-medium capitalize flex-1">{title}</p>
        {p.canAssign && <select className="input h-9 w-44" value={p.selectedUser} onChange={(e) => go(p.date, p.view, e.target.value)}><option value="">Toda a equipe</option>{p.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
        <div className="flex bg-surface border border-line rounded-xl p-1">{(["dia", "semana", "mes"] as const).map((v) => <button key={v} onClick={() => go(p.date, v)} className={cn("px-3 h-8 rounded-lg text-sm capitalize", p.view === v ? "bg-brand text-white" : "text-muted hover:text-fg")}>{v === "mes" ? "Mês" : v}</button>)}</div>
        <button onClick={() => openNew(new Date())} className="btn-primary btn-sm"><Plus size={14} /> Novo compromisso</button>
      </div>

      {p.view === "mes" && <MonthView date={date} appts={appts} chat={p.chatTasks ?? []} onDay={(d) => go(d.toISOString(), "dia")} onNew={openNew} onEdit={setEditing} onMove={onMove} />}
      {p.view === "semana" && <WeekView date={date} appts={appts} chat={p.chatTasks ?? []} onNew={openNew} onEdit={setEditing} onMove={onMove} />}
      {p.view === "dia" && <DayView appts={appts} users={p.users} chat={p.chatTasks ?? []} />}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Novo compromisso" : "Editar compromisso"} size="lg">
        {editing && <ApptForm a={editing === "new" ? null : editing} defaultDate={newDefault} {...p} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

const DND_TYPE = "application/x-forte-appt";
function ApptChip({ a, onEdit, draggable }: { a: A & { startAt: Date }; onEdit: (a: A) => void; draggable?: boolean }) {
  const [dragging, setDragging] = React.useState(false);
  return (
    <button onClick={() => onEdit(a)} draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData(DND_TYPE, a.id); e.dataTransfer.setData("text/plain", a.id); e.dataTransfer.effectAllowed = "move"; setDragging(true); }}
      onDragEnd={() => setDragging(false)}
      className={cn("block w-full min-w-0 text-left rounded-lg px-1.5 py-1 text-[11px] leading-tight border-l-2 bg-surface-2 hover:bg-brand/10 transition truncate", draggable && "cursor-grab active:cursor-grabbing", dragging && "opacity-40", ST_COLOR[a.status])} style={{ borderColor: a.type?.color ?? "#999" }} title={a.title}>
      <span className="font-medium">{fmtTime(a.startAt)}</span> {a.title}
    </button>
  );
}

const CHAT_ST: Record<string, string> = { ENVIADA: "opacity-60", CONCLUIDA: "opacity-60", FALHOU: "text-red-500", AGUARDANDO_ENVIO_MANUAL: "text-amber-600" };
function ChatChip({ c }: { c: ChatTaskChip }) {
  return (
    <Link href={c.conversationId ? `/forte-chat?c=${c.conversationId}` : "/forte-chat/tarefas"} className={cn("flex items-center gap-1 w-full min-w-0 text-left rounded-lg px-1.5 py-1 text-[11px] leading-tight border-l-2 border-gold bg-gold/10 hover:bg-gold/20 transition truncate", CHAT_ST[c.status])} title={`FORTE CHAT · ${c.title}${c.lead || c.client ? ` — ${(c.client ?? c.lead)!.name}` : ""}`}>
      <MessageCircle size={11} className="shrink-0 text-gold" /><span className="font-medium">{fmtTime(c.runAt)}</span> <span className="truncate">{c.title}</span>
    </Link>
  );
}

function MonthView({ date, appts, chat, onDay, onNew, onEdit, onMove }: { date: Date; appts: (A & { startAt: Date })[]; chat: ChatTaskChip[]; onDay: (d: Date) => void; onNew: (d: Date) => void; onEdit: (a: A) => void; onMove: (id: string, to: Date) => void }) {
  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(date)), end: endOfWeek(endOfMonth(date)) });
  const [over, setOver] = React.useState<number | null>(null);
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => <div key={d} className="px-2 py-2 text-[11px] font-medium text-muted uppercase">{d}</div>)}</div>
      <div className="grid grid-cols-7">
        {days.map((d) => { const list = appts.filter((a) => isSameDay(a.startAt, d)); return (
          <div key={+d} className={cn("min-h-[108px] border-b border-r border-line/70 p-1.5 group transition-colors", !isSameMonth(d, date) && "bg-surface-2/40", over === +d && "bg-brand/10 ring-1 ring-inset ring-brand/50")}
            onDragOver={(e) => { if (!e.dataTransfer.types.includes(DND_TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== +d) setOver(+d); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData(DND_TYPE); const a = appts.find((x) => x.id === id); if (!a) return; const n = new Date(d); n.setHours(a.startAt.getHours(), a.startAt.getMinutes(), 0, 0); onMove(id, n); }}>
            <div className="flex items-center justify-between mb-1"><button onClick={() => onDay(d)} className={cn("w-6 h-6 rounded-full text-xs grid place-items-center hover:bg-surface-2", isToday(d) && "bg-brand text-white font-semibold")}>{format(d, "d")}</button><button onClick={() => { const n = new Date(d); n.setHours(9, 0, 0, 0); onNew(n); }} className="opacity-0 group-hover:opacity-100 text-muted hover:text-brand"><Plus size={14} /></button></div>
            <div className="space-y-1">{list.slice(0, 3).map((a) => <ApptChip key={a.id} a={a} onEdit={onEdit} draggable />)}{chat.filter((c) => isSameDay(new Date(c.runAt), d)).slice(0, Math.max(0, 3 - list.length)).map((c) => <ChatChip key={c.id} c={c} />)}{list.length + chat.filter((c) => isSameDay(new Date(c.runAt), d)).length > 3 && <button onClick={() => onDay(d)} className="text-[11px] text-muted hover:text-brand px-1">+{list.length + chat.filter((c) => isSameDay(new Date(c.runAt), d)).length - 3} mais</button>}</div>
          </div>
        ); })}
      </div>
    </div>
  );
}

function WeekView({ date, appts, chat, onNew, onEdit, onMove }: { date: Date; appts: (A & { startAt: Date })[]; chat: ChatTaskChip[]; onNew: (d: Date) => void; onEdit: (a: A) => void; onMove: (id: string, to: Date) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i));
  const hours = Array.from({ length: 14 }, (_, i) => 7 + i);
  // Alvo do arraste: dia + hora + minuto (encaixa de 15 em 15 min pela altura dentro da célula)
  const [over, setOver] = React.useState<{ day: number; h: number; m: number } | null>(null);
  const slotAt = (e: React.DragEvent<HTMLDivElement>, d: Date, h: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = Math.min(3, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * 4))) * 15;
    return { day: +d, h, m };
  };
  return (
    <div className="card overflow-x-auto">
      <div className="min-w-[840px]">
        <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line sticky top-0 bg-surface z-10">
          <div />{days.map((d) => <div key={+d} className={cn("px-2 py-2 text-center border-l border-line/70", isToday(d) && "bg-brand/5")}><p className="text-[11px] uppercase text-muted">{format(d, "EEE", { locale: ptBR })}</p><p className={cn("text-lg font-semibold", isToday(d) && "text-brand")}>{format(d, "d")}</p></div>)}
        </div>
        {hours.map((h) => (
          <div key={h} className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line/60">
            <div className="text-[11px] text-muted px-2 py-1 text-right">{String(h).padStart(2, "0")}:00</div>
            {days.map((d) => { const list = appts.filter((a) => isSameDay(a.startAt, d) && a.startAt.getHours() === h); return (
              <div key={+d} className={cn("relative min-h-[52px] min-w-0 overflow-hidden border-l border-line/70 p-1 space-y-1 group transition-colors", isToday(d) && "bg-brand/[0.02]", over?.day === +d && over.h === h && "bg-brand/10")} onDoubleClick={() => { const n = new Date(d); n.setHours(h, 0, 0, 0); onNew(n); }}
                onDragOver={(e) => { if (!e.dataTransfer.types.includes(DND_TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; const s = slotAt(e, d, h); if (!over || over.day !== s.day || over.h !== s.h || over.m !== s.m) setOver(s); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o?.day === +d && o.h === h ? null : o)); }}
                onDrop={(e) => { e.preventDefault(); const s = slotAt(e, d, h); setOver(null); const id = e.dataTransfer.getData(DND_TYPE); if (!id) return; const n = new Date(d); n.setHours(s.h, s.m, 0, 0); onMove(id, n); }}>
                {over?.day === +d && over.h === h && <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-brand" style={{ top: `${(over.m / 60) * 100}%` }}><span className="absolute right-1 -top-2.5 rounded bg-brand px-1 text-[10px] font-semibold text-white">{format(d, "EEE", { locale: ptBR })} {String(h).padStart(2, "0")}:{String(over.m).padStart(2, "0")}</span></div>}
                {list.map((a) => <ApptChip key={a.id} a={a} onEdit={onEdit} draggable />)}
                {chat.filter((c) => isSameDay(new Date(c.runAt), d) && new Date(c.runAt).getHours() === h).map((c) => <ChatChip key={c.id} c={c} />)}
              </div>
            ); })}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted px-3 py-2">Dê dois cliques em um horário para criar um compromisso · Arraste um compromisso para cima/baixo para mudar o horário e para os lados para mudar o dia.</p>
    </div>
  );
}

function DayView({ appts, users, chat }: { appts: (A & { startAt: Date })[]; users: Opt[]; chat: ChatTaskChip[] }) {
  if (chat.length) return (
    <div className="space-y-3">
      {appts.length > 0 && <ul className="card divide-y divide-line">{appts.map((a) => <MeetingRow key={a.id} a={a} users={users} showClient />)}</ul>}
      <div className="card p-3"><p className="text-xs font-medium text-muted mb-2 flex items-center gap-1.5"><MessageCircle size={13} className="text-gold" /> Agendado no FORTE CHAT</p><div className="space-y-1">{chat.map((c) => <div key={c.id} className="flex items-center gap-2"><div className="flex-1 min-w-0"><ChatChip c={c} /></div><span className="text-[11px] text-muted shrink-0">{c.assignee?.name}{c.lead || c.client ? ` · ${(c.client ?? c.lead)!.name}` : ""}</span></div>)}</div></div>
    </div>
  );
  if (!appts.length) return <div className="card p-10 text-center text-sm text-muted flex flex-col items-center gap-2"><CalendarDays size={22} /> Nenhum compromisso neste dia.</div>;
  return <ul className="card divide-y divide-line">{appts.map((a) => <MeetingRow key={a.id} a={a} users={users} showClient />)}</ul>;
}

function ApptForm({ a, defaultDate, users, types, clients, leads, canAssign, currentUserId, onDone }: { a: A | null; defaultDate: Date; onDone: () => void } & Pick<Props, "users" | "types" | "clients" | "leads" | "canAssign" | "currentUserId">) {
  const action = a ? updateAppointment.bind(null, a.id) : createAppointment;
  return (
    <ActionForm action={action} success={a ? "Compromisso atualizado." : "Compromisso criado."} onDone={onDone} className="grid sm:grid-cols-2 gap-3">
      <Field label="Título" className="sm:col-span-2"><input name="title" className="input" defaultValue={a?.title ?? ""} required autoFocus /></Field>
      <Field label="Data e hora"><input name="startAt" type="datetime-local" className="input" defaultValue={toInputDateTime(a ? a.startAt : defaultDate)} required /></Field>
      <Field label="Duração (min)"><input name="durationMin" type="number" className="input" defaultValue={a?.durationMin ?? 60} /></Field>
      <Field label="Tipo"><select name="typeId" className="input" defaultValue={a?.typeId ?? types[0]?.id}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      <Field label="Responsável"><select name="ownerId" className="input" defaultValue={a?.ownerId ?? currentUserId} disabled={!canAssign}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
      <Field label="Cliente relacionado"><select name="clientId" className="input" defaultValue={a?.clientId ?? ""}><option value="">—</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Lead relacionado"><select name="leadId" className="input" defaultValue={a?.leadId ?? ""}><option value="">—</option>{leads.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Link da reunião" className="sm:col-span-2"><input name="link" className="input" defaultValue={a?.link ?? ""} placeholder="https://meet.google.com/..." /></Field>
      <Field label="Descrição" className="sm:col-span-2"><textarea name="description" className="input" rows={2} defaultValue={a?.description ?? ""} /></Field>
      <div className="sm:col-span-2 flex items-center justify-between">{a ? <span className="flex items-center gap-2 text-xs text-muted"><Badge>{a.status}</Badge>{a.client && <Link href={`/clientes/${a.client.id}`} className="hover:text-brand">Abrir cliente</Link>}</span> : <span />}<SubmitButton>{a ? <><Pencil size={14} /> Salvar</> : "Criar compromisso"}</SubmitButton></div>
    </ActionForm>
  );
}

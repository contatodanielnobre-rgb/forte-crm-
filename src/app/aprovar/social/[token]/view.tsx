"use client";
/* O cliente lê o roteiro de cada semana (etapa 1) e, depois, abre o material no Drive (etapa 2).
   Em cada semana ele toca em Aprovar ou Pedir alteração; a resposta é salva na hora e chega para a equipe no CRM. */
import * as React from "react";
import { Check, CheckCheck, ExternalLink, FileText, FolderOpen, Loader2, PencilLine, RotateCcw, Send, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMENT_MAX, type PublicCampaign, type PublicItem, type Stage } from "@/lib/social/shared";
import { Brand } from "../../[slug]/[token]/parts";
import { respondAction } from "./actions";

const solid = "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 text-[15px] font-semibold text-white transition hover:bg-emerald-700 active:scale-[.98] disabled:opacity-60";
const outline = "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-zinc-300 bg-white px-4 text-[15px] font-semibold text-zinc-800 transition hover:border-brand hover:text-brand active:scale-[.98] disabled:opacity-60";

export function SocialReview({ token, initial, staff, start }: { token: string; initial: PublicCampaign; staff: boolean; start: Stage }) {
  const [data, setData] = React.useState(initial);
  const [stage, setStage] = React.useState<Stage>(start);
  const list = data.items.filter((i) => i.stage === stage);
  const count = (s: Stage) => { const l = data.items.filter((i) => i.stage === s); return { total: l.length, done: l.filter((i) => i.decision !== "PENDENTE").length }; };
  const r = count("ROTEIRO"), e = count("ENTREGA");
  const finished = list.length > 0 && list.every((i) => i.decision !== "PENDENTE");
  const changes = list.filter((i) => i.decision === "AJUSTE").length;

  return (
    <main className="min-h-dvh bg-zinc-50 text-zinc-900 [color-scheme:light]" data-testid="social-review">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-5 py-4">
          <Brand className="h-10" />
          {staff && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">Você está vendo como cliente</span>}
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-5 pb-16 pt-6">
        <p className="text-sm text-zinc-500">Olá, {data.clientName}!</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{data.name}</h1>
        <p className="mt-1 text-sm text-zinc-500">{stage === "ROTEIRO" ? "Leia o roteiro de cada semana e aprove ou peça alterações." : "Abra o material de cada semana no Drive e aprove ou peça alterações."}{data.responsible ? ` Responsável: ${data.responsible}.` : ""}</p>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-zinc-200/70 p-1" role="tablist">
          {(["ROTEIRO", "ENTREGA"] as Stage[]).map((s) => {
            const c = s === "ROTEIRO" ? r : e, off = c.total === 0;
            return (
              <button key={s} role="tab" aria-selected={stage === s} disabled={off} onClick={() => setStage(s)} data-testid={`tab-${s}`}
                className={cn("rounded-xl px-3 py-2.5 text-left text-sm transition", stage === s ? "bg-white shadow-sm" : "text-zinc-600", off && "opacity-50")}>
                <span className="flex items-center gap-1.5 font-semibold">{s === "ROTEIRO" ? <FileText size={15} /> : <FolderOpen size={15} />}{s === "ROTEIRO" ? "1. Roteiro" : "2. Material"}</span>
                <span className="mt-0.5 block text-xs text-zinc-500">{off ? (s === "ENTREGA" ? "Em produção" : "Em breve") : `${c.done} de ${c.total} respondidas`}</span>
              </button>
            );
          })}
        </div>

        {finished && (
          <div className={cn("mt-5 flex items-start gap-3 rounded-2xl border p-4", changes ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50")} data-testid="social-finished">
            {changes ? <PencilLine className="mt-0.5 shrink-0 text-amber-600" size={20} /> : <CheckCheck className="mt-0.5 shrink-0 text-emerald-600" size={20} />}
            <p className="text-sm">{changes ? `Recebemos seus pedidos de alteração (${changes}). A equipe da Forte já foi avisada e volta com a nova versão.` : `Tudo aprovado! A equipe da Forte já foi avisada.${stage === "ROTEIRO" ? " Agora seguimos para a produção." : " Agora é programar as postagens."}`}</p>
          </div>
        )}

        <ul className="mt-5 space-y-4">
          {list.map((i) => <Week key={i.id} item={i} token={token} onSaved={setData} />)}
        </ul>
        {!list.length && <p className="mt-10 text-center text-sm text-zinc-500">Nada para aprovar nesta etapa ainda.</p>}
        <p className="mt-10 text-center text-xs text-zinc-400">Forte Company · Marketing e Vendas</p>
      </div>
    </main>
  );
}

function Week({ item, token, onSaved }: { item: PublicItem; token: string; onSaved: (d: PublicCampaign) => void }) {
  const [writing, setWriting] = React.useState(false);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<null | "ok" | "change">(null);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const answered = item.decision !== "PENDENTE" && !editing;

  async function send(decision: "APROVADO" | "AJUSTE") {
    if (decision === "AJUSTE" && text.trim().length < 3) { setError("Escreva o que você quer alterar."); return; }
    setBusy(decision === "APROVADO" ? "ok" : "change"); setError(null);
    const res = await respondAction(token, item.id, decision, decision === "AJUSTE" ? text : "");
    setBusy(null);
    if (res.error || !res.data) { setError(res.error ?? "Não consegui salvar."); return; }
    setWriting(false); setEditing(false); setText(""); onSaved(res.data);
  }

  return (
    <li className={cn("rounded-2xl border bg-white p-5 shadow-sm", item.decision === "APROVADO" && !editing ? "border-emerald-200" : item.decision === "AJUSTE" && !editing ? "border-amber-200" : "border-zinc-200")} data-testid="social-week" data-decision={item.decision}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">Semana {item.week}</p>
        {item.decision === "APROVADO" && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700"><Check size={12} />Aprovado</span>}
        {item.decision === "AJUSTE" && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800"><PencilLine size={12} />Alteração pedida</span>}
      </div>
      {item.content && <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-zinc-800">{item.content}</p>}
      {item.stage === "ENTREGA" && item.driveUrl && (
        <a href={item.driveUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-900 px-4 text-[15px] font-semibold text-white transition hover:bg-zinc-800" data-testid="drive-link">
          <FolderOpen size={18} />Abrir material no Drive<ExternalLink size={14} className="opacity-60" />
        </a>
      )}

      {answered ? (
        <div className="mt-4 border-t border-zinc-100 pt-3">
          {item.decision === "AJUSTE" && item.comment && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Seu pedido:</b> {item.comment}</p>}
          <button className="mt-2 inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900" onClick={() => { setEditing(true); setText(item.decision === "AJUSTE" ? item.comment ?? "" : ""); }} data-testid="change-answer"><RotateCcw size={13} />Mudar minha resposta</button>
        </div>
      ) : writing ? (
        <div className="mt-4 border-t border-zinc-100 pt-4">
          <label className="text-sm font-medium" htmlFor={`c-${item.id}`}>O que você quer alterar?</label>
          <textarea id={`c-${item.id}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={COMMENT_MAX} rows={4} placeholder="Ex.: trocar o gancho do início, mudar a chamada final..." className="mt-2 w-full rounded-xl border border-zinc-300 p-3 text-[15px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15" data-testid="change-text" />
          <div className="mt-3 flex gap-2">
            <button className={outline} onClick={() => { setWriting(false); setError(null); }} disabled={!!busy}><X size={16} />Voltar</button>
            <button className={cn(solid, "bg-brand hover:bg-brand-600")} onClick={() => send("AJUSTE")} disabled={!!busy} data-testid="send-change">{busy === "change" ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Enviar pedido</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex gap-2 border-t border-zinc-100 pt-4">
          <button className={outline} onClick={() => { setWriting(true); setError(null); }} disabled={!!busy} data-testid="ask-change"><PencilLine size={16} />Pedir alteração</button>
          <button className={solid} onClick={() => send("APROVADO")} disabled={!!busy} data-testid="approve">{busy === "ok" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Aprovar</button>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </li>
  );
}

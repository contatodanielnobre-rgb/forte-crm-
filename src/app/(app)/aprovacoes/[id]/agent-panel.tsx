"use client";
/* O passo a passo da IA: o que ela está fazendo em cada slide reprovado, o antes e o depois e o botão da reaprovação. */
import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Bot, Check, CheckCheck, Loader2, RefreshCw, Send, Sparkles, ThumbsUp, Trash2, X } from "lucide-react";
import { Badge, Modal } from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";
import { ACTIVE_REVISION, REVISION_STEPS, type AgentState, type RevisionStatus, type RevisionView } from "@/lib/approvals/shared";
import { reviseSlide, runAgent } from "../api";
import { AutoSwitch } from "../auto-switch";

const LABEL: Record<RevisionStatus, [string, "amber" | "green" | "red" | "blue" | "gray"]> = {
  FILA: ["Na fila", "blue"], ANALISANDO: ["Analisando", "blue"], GERANDO: ["Criando a arte", "blue"], CONFERINDO: ["Conferindo", "blue"],
  PRONTA: ["Pronto para reenviar", "green"], HUMANO: ["Precisa de você", "amber"], FALHOU: ["Não deu certo", "red"], ENVIADA: ["Enviado ao cliente", "green"], DESCARTADA: ["Descartado", "gray"],
};
const running = (r: RevisionView) => ACTIVE_REVISION.includes(r.status);
const stamp = (s: AgentState) => `${s.status}:${s.round}:${s.revisions.map((r) => `${r.id}${r.status}`).join()}`;

export function AgentPanel({ id, initial, busy, onResend }: { id: string; initial: AgentState; busy: boolean; onResend: (ready: number, left: number) => void }) {
  const router = useRouter();
  const { push } = useToast();
  const [state, setState] = React.useState(initial);
  const [acting, setActing] = React.useState<string | null>(null);
  const [again, setAgain] = React.useState<RevisionView | null>(null);
  const [extra, setExtra] = React.useState("");
  const [zoom, setZoom] = React.useState<{ src: string; label: string } | null>(null);
  const seen = React.useRef(stamp(initial));
  React.useEffect(() => { setState(initial); seen.current = stamp(initial); }, [initial]);

  const load = React.useCallback(async () => {
    const r = await fetch(`/api/aprovacoes/${id}/agente`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const next = (await r.json()) as AgentState;
    setState(next);
    // mudou de situação (ficou pronto, reabriu sozinho): atualiza o resto da tela
    if (stamp(next) !== seen.current) { seen.current = stamp(next); router.refresh(); }
  }, [id, router]);

  const active = state.revisions.some(running);
  // logo depois que o cliente finaliza, os pedidos levam um instante para aparecer
  const expecting = state.status === "AJUSTES" && state.waiting > 0 && !state.revisions.length;
  React.useEffect(() => {
    if (!active && !expecting) return;
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, active ? 3000 : 6000);
    return () => window.clearInterval(t);
  }, [active, expecting, load]);

  const act = async (key: string, run: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setActing(key);
    const r = await run();
    if (!r.ok) push(r.error || "Não deu certo.", "error"); else push(done);
    await load();
    setActing(null);
  };

  const ready = state.revisions.filter((r) => r.status === "PRONTA").length;
  const open = state.status === "AJUSTES";
  const left = open ? state.revisions.filter((r) => r.status !== "PRONTA").length + state.waiting : 0;
  const cost = state.revisions.reduce((n, r) => n + r.cost, 0);
  if (!state.revisions.length && !(open && state.waiting)) return null;

  return (
    <section className="card overflow-hidden" data-testid="agent-panel" data-active={active}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[radial-gradient(120%_160%_at_100%_0%,rgba(217,30,58,.16),transparent_55%)] p-4 sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-white", active && "animate-pulse")}>{active ? <Sparkles size={20} /> : <Bot size={20} />}</span>
          <div className="min-w-0">
            <h2 className="font-semibold">{state.sent ? "Ajustes feitos pela IA, já com o cliente" : active ? "A IA está ajustando os slides" : state.revisions.length ? (left ? "A IA terminou: confira" : "Ajustes prontos") : "Ajustar com IA"}</h2>
            <p className="text-xs text-muted">{state.revisions.length ? `${state.revisions.filter((r) => !running(r)).length} de ${state.revisions.length} concluídos` : `${state.waiting} ${state.waiting === 1 ? "slide aguardando" : "slides aguardando"}`}{cost > 0 ? ` · custo estimado US$ ${cost.toFixed(2)}` : ""}</p>
          </div>
        </div>
        <AutoSwitch compact on={state.auto} onChange={(auto) => setState((s) => ({ ...s, auto }))} />
      </header>

      {open && state.waiting > 0 && !active && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4 sm:px-5">
          <p className="flex-1 text-sm text-muted">{state.revisions.length ? `Ainda há ${state.waiting} slide(s) com ajuste sem passar pela IA.` : "A IA lê o pedido, abre o estúdio deste carrossel, refaz o slide e confere antes de entregar."}</p>
          <button type="button" className="btn-primary btn-sm" disabled={!!acting} onClick={() => void act("run", () => runAgent(id), "A IA começou.")} data-testid="agent-run">{acting === "run" ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}Pedir para a IA ajustar</button>
        </div>
      )}

      <ul className="divide-y divide-line">
        {state.revisions.map((r) => {
          const [text, tone] = LABEL[r.status];
          const done = !running(r);
          return (
            <li key={r.id} className="p-4 sm:p-5" data-testid="agent-item" data-status={r.status}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{r.label}</h3><Badge tone={tone}>{text}</Badge>
                {r.attempts > 1 && <span className="text-xs text-muted">{r.attempts} tentativas</span>}
              </div>
              <p className="mt-1.5 rounded-lg bg-brand/10 px-3 py-2 text-sm"><b>Pedido do cliente:</b> <span className="whitespace-pre-line break-words">{r.request}</span>{r.extra ? <span className="mt-1 block text-muted"><b>Sua orientação:</b> {r.extra}</span> : null}</p>

              <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
                <ol className="space-y-0" data-testid="agent-steps">
                  {REVISION_STEPS.map(([key, label], i) => {
                    const s = r.steps.find((x) => x.key === key);
                    const state_ = !s ? "wait" : s.state === "doing" && done ? "error" : s.state;
                    return (
                      <li key={key} className="relative flex gap-3 pb-3.5 last:pb-0" data-step={key} data-state={state_}>
                        {i < REVISION_STEPS.length - 1 && <span aria-hidden className={cn("absolute left-[13px] top-7 h-[calc(100%-24px)] w-px", state_ === "done" ? "bg-emerald-500" : "bg-line")} />}
                        <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold", state_ === "done" ? "bg-emerald-500 text-white" : state_ === "doing" ? "bg-brand text-white ring-4 ring-brand/20" : state_ === "error" ? "bg-amber-500 text-white" : "bg-surface-2 text-muted")}>
                          {state_ === "done" ? <Check size={14} strokeWidth={3} /> : state_ === "doing" ? <Loader2 size={14} className="animate-spin" /> : state_ === "error" ? <AlertTriangle size={13} /> : i + 1}
                        </span>
                        <div className="min-w-0 pt-1">
                          <p className={cn("text-sm leading-tight", state_ === "wait" ? "text-muted" : "font-medium")}>{label}{state_ === "doing" && <span className="animate-pulse">…</span>}</p>
                          {s?.note && key !== "pedido" && <p className="mt-0.5 break-words text-xs text-muted">{s.note}</p>}
                          {s?.note && key === "pedido" && state_ === "error" && <p className="mt-0.5 text-xs text-muted">{s.note}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2" data-testid="agent-compare">
                    <figure className="min-w-0">
                      <button type="button" className="block w-full overflow-hidden rounded-xl border border-line bg-surface-2" onClick={() => setZoom({ src: r.before, label: `${r.label}: antes` })}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={r.before} alt={`${r.label} antes`} className="w-full object-contain" />
                      </button>
                      <figcaption className="mt-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">Antes</figcaption>
                    </figure>
                    <ArrowRight size={16} className="text-brand" />
                    <figure className="min-w-0">
                      {r.after ? (
                        <button type="button" className={cn("block w-full overflow-hidden rounded-xl border-2 bg-surface-2", r.status === "PRONTA" || r.status === "ENVIADA" ? "border-emerald-500" : "border-amber-500")} onClick={() => setZoom({ src: r.after!, label: `${r.label}: depois` })} data-testid="agent-after">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={r.after} alt={`${r.label} depois`} className="w-full object-contain" />
                        </button>
                      ) : (
                        <div className="grid aspect-[4/5] w-full place-items-center rounded-xl border border-dashed border-line bg-surface-2 text-muted">
                          {running(r) ? <span className="flex flex-col items-center gap-2 text-xs"><Loader2 className="animate-spin text-brand" />{r.status === "GERANDO" ? "Criando a arte…" : r.status === "CONFERINDO" ? "Conferindo…" : "Preparando…"}</span> : <X />}
                        </div>
                      )}
                      <figcaption className="mt-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">Depois</figcaption>
                    </figure>
                  </div>
                  {r.verdict && done && <p className="mt-2 flex items-start gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs"><CheckCheck size={14} className="mt-0.5 shrink-0 text-brand" /><span><b>Conferência da IA{r.score !== null ? ` (${r.score}/10)` : ""}:</b> {r.verdict}</span></p>}
                </div>
              </div>

              {r.error && done && <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm" role="alert"><AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" />{r.error}</p>}
              {open && !state.sent && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {done && <button type="button" className="btn-secondary btn-sm" disabled={!!acting || busy} onClick={() => { if (r.status === "FALHOU") return void act(r.id, () => reviseSlide(id, r.id, "refazer", r.extra ?? ""), "A IA voltou a trabalhar neste slide."); setExtra(r.extra ?? ""); setAgain(r); }} data-testid="agent-again"><RefreshCw size={13} />{r.status === "FALHOU" ? "Tentar de novo" : "Pedir de novo"}</button>}
                  {r.status === "HUMANO" && r.after && <button type="button" className="btn-secondary btn-sm" disabled={!!acting || busy} onClick={() => void act(r.id, () => reviseSlide(id, r.id, "aceitar"), "Arte aceita.")} data-testid="agent-accept"><ThumbsUp size={13} />Usar assim mesmo</button>}
                  <button type="button" className="btn-ghost btn-sm" disabled={!!acting || busy} onClick={() => void act(r.id, () => reviseSlide(id, r.id, "descartar"), "Ajuste descartado. A imagem do cliente continua a antiga.")} data-testid="agent-drop">{acting === r.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}Descartar</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {open && !state.sent && !!state.revisions.length && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 sm:px-5">
          <p className="text-sm text-muted">{active ? "Assim que a IA terminar, o botão libera." : state.auto && !left ? "Reenvio automático ligado: o link reabre sozinho." : left ? `${ready} pronto(s) · ${left} ainda sem arte nova.` : "Confira o antes e depois e mande a reaprovação."}</p>
          <button type="button" className="btn-primary" disabled={active || busy || !ready} onClick={() => onResend(ready, left)} data-testid="agent-resend">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Mandar a reaprovação</button>
        </footer>
      )}

      <Modal open={!!zoom} onClose={() => setZoom(null)} title={zoom?.label ?? ""} size="lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {zoom && <img src={zoom.src} alt={zoom.label} className="mx-auto max-h-[70vh] w-auto max-w-full rounded-xl" />}
      </Modal>
      <Modal open={!!again} onClose={() => setAgain(null)} title={again ? `Pedir de novo: ${again.label.toLowerCase()}` : ""} size="sm">
        <p className="text-sm text-muted">A IA refaz a partir do slide original. Se quiser, diga o que ela precisa acertar.</p>
        <textarea className="input mt-3 min-h-24 w-full" value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={1500} placeholder="Ex.: use uma mulher de blazer, mantendo a mesma cor laranja dos outros slides." data-testid="agent-extra" />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setAgain(null)}>Cancelar</button>
          <button type="button" className="btn-primary btn-sm" disabled={!!acting} data-testid="agent-again-ok" onClick={() => { const r = again!; setAgain(null); void act(r.id, () => reviseSlide(id, r.id, "refazer", extra), "A IA vai refazer."); }}><Sparkles size={13} />Refazer</button>
        </div>
      </Modal>
    </section>
  );
}

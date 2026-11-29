"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, Check, ClipboardList, Clock3, Copy, Download, ExternalLink, ImageUp, Loader2, MessageCircle, PencilLine, RefreshCw, RotateCcw, Sparkles, Trash2, XCircle } from "lucide-react";
import { Badge, Modal } from "@/components/ui";
import { useToast } from "@/components/toast";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { STATUS_LABEL, STATUS_TONE, slideLabel, whatsappLink, type AgentState, type ApprovalStatus, type Decision } from "@/lib/approvals/shared";
import { AgentPanel } from "./agent-panel";
import { cn } from "@/lib/utils";
import { closeApproval, deleteApproval, reopenApproval, replaceSlide } from "../api";
import { copyText } from "../copy-link";
import { ACCEPT, ACCEPT_HINT, accepted, uploadAll } from "../upload";
import { Media } from "@/components/approval-media";

interface A { id: string; title: string; clientName: string; clientPhone: string | null; message: string | null; status: ApprovalStatus; round: number; path: string; createdBy: string | null; createdAt: string; viewedAt: string | null; respondedAt: string | null; expiresAt: string; expired: boolean }
interface S { id: string; carousel: number; carouselTitle: string | null; caption: string | null; position: number; kind: string; width: number | null; height: number | null; decision: Decision; comment: string | null; previousComment: string | null; url: string; download: string; newer: string | null }

interface V { id: string; label: string; kind: string; request: string | null; by: string; version: number; at: string; before: string; after: string }

export function Detail({ approval: a, slides, fresh, base, agent, archived }: { approval: A; slides: S[]; fresh: boolean; base: string; agent: AgentState; archived: V[] }) {
  const router = useRouter();
  const { push } = useToast();
  const [origin, setOrigin] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [ask, setAsk] = React.useState<null | "close" | "delete" | "reopen">(null);
  const [view, setView] = React.useState<S | null>(null);
  const [drawer, setDrawer] = React.useState(false);
  const [resent, setResent] = React.useState(false);
  const linkBox = React.useRef<HTMLElement>(null);
  React.useEffect(() => setOrigin(base || window.location.origin), [base]);

  const link = origin + a.path;
  const many = new Set(slides.map((s) => s.carousel)).size > 1;
  const ok = slides.filter((s) => s.decision === "APROVADO").length, changes = slides.filter((s) => s.decision === "AJUSTE");
  const pending = slides.length - ok - changes.length;
  const cars = [...new Set(slides.map((s) => s.carousel))];
  const first = a.clientName.split(" ")[0];
  const hasVideo = slides.some((s) => s.kind === "VIDEO"), hasArt = slides.some((s) => s.kind !== "VIDEO");
  const what = hasVideo ? (hasArt ? "Suas artes e vídeos estão prontos" : slides.length === 1 ? "Seu vídeo está pronto" : "Seus vídeos estão prontos") : "Seus carrosséis estão prontos";

  const send = a.round > 1
    ? `Olá, ${first}! Fizemos os ajustes que você pediu em "${a.title}" ✨\nO link abre direto no que mudou: é só conferir e aprovar por aqui: ${link}`
    : `Olá, ${first}! Aqui é da Forte Company. ${what} para aprovação: ${link}\nÉ só passar os itens, aprovar e, se quiser mudar algo, tocar em "Não gostei".`;
  const ready = `Olá, ${first}! Aqui ${hasVideo && !hasArt ? "estão os vídeos aprovados" : "está o material aprovado"} de "${a.title}".`;
  const summary = `Ajustes pedidos por ${a.clientName} em "${a.title}":\n${changes.map((s) => `• ${slideLabel(s, many)}: ${s.comment}`).join("\n")}`;

  const copy = async (text: string, done: string) => push((await copyText(text)) ? done : "Não consegui copiar.", "success");
  const run = async (key: string, action: () => Promise<{ ok: boolean; error?: string }>, done: string, after?: () => void) => {
    setBusy(key);
    try {
      const r = await action();
      if (!r.ok) throw new Error(r.error);
      push(done); setAsk(null); if (after) after(); else router.refresh();
    } catch (e) { push(e instanceof Error ? e.message : "Não deu certo. Tente de novo.", "error"); }
    finally { setBusy(null); }
  };
  const upload = async (s: S, file: File) => {
    if (!accepted(file)) return push(ACCEPT_HINT, "error");
    await run(s.id, async () => { const [sent] = await uploadAll([file]); return replaceSlide(a.id, s.id, { from: "envio", ...sent }); }, "Arquivo trocado.");
  };
  const downloadAll = () => slides.forEach((s, i) => window.setTimeout(() => { const l = document.createElement("a"); l.href = s.download; l.download = ""; l.rel = "noopener"; document.body.appendChild(l); l.click(); l.remove(); }, i * 700));

  const open = a.status === "AGUARDANDO";
  const prepared = a.status === "AJUSTES" && !agent.sent ? agent.revisions.filter((r) => r.status === "PRONTA").length : 0;
  const resend = () => run("ask", () => reopenApproval(a.id), "Reaprovação aberta: agora é só mandar o link.", () => {
    setResent(true); router.refresh(); window.setTimeout(() => linkBox.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 600);
  });
  return (
    <div className="space-y-4" data-testid="approval-detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl sm:text-2xl font-semibold tracking-tight">{a.title}</h1><span data-testid="detail-status" data-status={a.status}><Badge tone={a.expired ? "gray" : STATUS_TONE[a.status]}>{a.expired ? "Prazo vencido" : STATUS_LABEL[a.status]}</Badge></span>{a.round > 1 && <Badge tone="blue">{a.round}ª versão</Badge>}</div>
          <p className="mt-1 text-sm text-muted">{a.clientName} · enviado em {fmtDate(a.createdAt)}{a.createdBy ? ` por ${a.createdBy}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!open && a.status !== "ENCERRADO" && <button type="button" className="btn-primary btn-sm" onClick={() => setAsk("reopen")} data-testid="reopen"><RotateCcw size={14} />Reenviar ao cliente</button>}
          {(a.status === "ENCERRADO" || a.expired) && <button type="button" className="btn-primary btn-sm" onClick={() => setAsk("reopen")} data-testid="reopen"><RotateCcw size={14} />Reativar o link</button>}
          {!!archived.length && <button type="button" className="btn-secondary btn-sm" onClick={() => setDrawer(true)} data-testid="archived-open"><Archive size={14} />Arquivados e alterados ({archived.length})</button>}
          <button type="button" className="btn-secondary btn-sm" onClick={downloadAll}><Download size={14} />{hasVideo ? "Baixar tudo" : "Baixar as artes"}</button>
          {a.status !== "ENCERRADO" && <button type="button" className="btn-ghost btn-sm" onClick={() => setAsk("close")} data-testid="close-link"><XCircle size={14} />Encerrar link</button>}
          <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => setAsk("delete")} aria-label="Excluir" data-testid="delete"><Trash2 size={14} /></button>
        </div>
      </div>

      {a.status !== "ENCERRADO" && (
        <section ref={linkBox} className={cn("card p-4 sm:p-5", (fresh || (resent && open)) && "ring-2 ring-brand")} data-testid="link-box">
          <p className="flex items-center gap-2 text-sm font-semibold">{(fresh || (a.round > 1 && open)) && <Sparkles size={16} className="text-brand" />}{fresh ? "Link pronto! Agora é só mandar para o cliente." : a.round > 1 && open ? "Link de reaprovação: mande para o cliente" : "Link do cliente"}</p>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input readOnly value={link} onFocus={(e) => e.target.select()} className="input flex-1 font-mono !text-xs" data-testid="link" />
            <button type="button" className="btn-primary" onClick={() => void copy(link, "Link copiado.")} data-testid="detail-copy"><Copy size={15} />Copiar</button>
            <a href={whatsappLink(a.clientPhone, a.status === "APROVADO" ? ready : send)} target="_blank" rel="noopener noreferrer" className="btn bg-emerald-600 text-white hover:bg-emerald-700" data-testid="whatsapp"><MessageCircle size={15} />{a.status === "APROVADO" ? "Enviar artes no WhatsApp" : a.round > 1 ? "Mandar reaprovação no WhatsApp" : "Mandar no WhatsApp"}</a>
            <a href={a.path} target="_blank" rel="noopener noreferrer" className="btn-secondary" title="Atenção: o que for marcado lá conta como resposta do cliente"><ExternalLink size={15} />Abrir</a>
          </div>
          <p className="mt-2 text-xs text-muted">Quem tiver o link pode ver e responder. Vale até {fmtDate(a.expiresAt)}.</p>
        </section>
      )}

      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-1.5" data-testid="count-ok"><span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-500 text-white"><Check size={13} strokeWidth={3} /></span><b>{ok}</b> aprovados</span>
          <span className="inline-flex items-center gap-1.5" data-testid="count-change"><span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white"><PencilLine size={12} /></span><b>{changes.length}</b> com ajuste</span>
          <span className="inline-flex items-center gap-1.5 text-muted"><Clock3 size={15} /><b>{pending}</b> sem resposta</span>
          <span className="ml-auto text-xs text-muted">{a.respondedAt ? `Finalizado em ${fmtDateTime(a.respondedAt)}` : a.viewedAt ? `Cliente abriu em ${fmtDateTime(a.viewedAt)}` : "Ainda não foi aberto"}</span>
        </div>
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-2"><span className="bg-emerald-500 transition-[width] duration-700" style={{ width: `${(ok / slides.length) * 100}%` }} /><span className="bg-brand transition-[width] duration-700" style={{ width: `${(changes.length / slides.length) * 100}%` }} /></div>
        {a.message && <p className="mt-3 whitespace-pre-line rounded-xl bg-surface-2 p-3 text-sm text-muted"><b className="text-fg">Seu recado:</b> {a.message}</p>}
      </section>

      <AgentPanel id={a.id} initial={agent} busy={busy === "ask"} onResend={(_ready, left) => (left ? setAsk("reopen") : void resend())} />

      {!!changes.length && (
        <section className="card border-brand/40 p-4 sm:p-5" data-testid="changes">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-brand">O que o cliente pediu para mudar</h2><button type="button" className="btn-secondary btn-sm" onClick={() => void copy(summary, "Resumo copiado.")}><ClipboardList size={14} />Copiar resumo</button></div>
          <ul className="mt-3 divide-y divide-line">
            {changes.map((s) => <li key={s.id} className="flex items-start gap-3 py-2.5 text-sm"><Media kind={s.kind} src={s.url} className={cn("h-16 rounded-lg object-cover", s.kind === "VIDEO" ? "w-10 shrink-0" : "w-auto")} /><div className="min-w-0"><p className="font-medium">{slideLabel(s, many)}</p><p className="whitespace-pre-line break-words text-muted">{s.comment}</p></div></li>)}
          </ul>
          <p className="mt-2 text-xs text-muted">Corrija, troque o arquivo abaixo e toque em “Reenviar ao cliente”. O mesmo link mostra a versão nova.</p>
        </section>
      )}

      {cars.map((n) => {
        const mine = slides.filter((s) => s.carousel === n);
        return (
          <section key={n} className="card p-4 sm:p-5">
            <h2 className="font-semibold">{mine.every((s) => s.kind === "VIDEO") ? (many ? `Vídeo ${n}` : "Vídeo") : many ? `Carrossel ${n}` : "Carrossel"}{mine[0].carouselTitle ? ` · ${mine[0].carouselTitle}` : ""}</h2>
            {mine[0].caption && <p className="mt-1 whitespace-pre-line text-sm text-muted line-clamp-3">{mine[0].caption}</p>}
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {mine.map((s) => (
                <li key={s.id} className={cn("flex flex-col overflow-hidden rounded-2xl border", s.decision === "APROVADO" ? "border-emerald-500" : s.decision === "AJUSTE" ? "border-brand" : "border-line")} data-testid="detail-slide" data-decision={s.decision}>
                  <button type="button" onClick={() => setView(s)} className="relative block bg-surface-2" style={{ aspectRatio: s.width && s.height ? s.width / s.height : 0.8 }}>
                    <Media kind={s.kind} src={s.url} alt={slideLabel(s, many)} loading="lazy" className="h-full w-full object-cover" />
                    <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">{s.position}</span>
                    {s.decision !== "PENDENTE" && <span className={cn("absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full text-white ring-2 ring-white", s.decision === "APROVADO" ? "bg-emerald-500" : "bg-brand")}>{s.decision === "APROVADO" ? <Check size={14} strokeWidth={3} /> : <PencilLine size={13} />}</span>}
                    {busy === s.id && <span className="absolute inset-0 grid place-items-center bg-black/55 text-white"><Loader2 className="animate-spin" /></span>}
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-2.5 text-xs">
                    {s.decision === "AJUSTE" ? <p className="whitespace-pre-line break-words rounded-lg bg-brand/10 p-2 text-fg">{s.comment}</p> : <p className="text-muted">{s.decision === "APROVADO" ? "Aprovado" : s.previousComment ? "Versão nova, sem resposta" : "Sem resposta"}</p>}
                    {s.previousComment && s.decision !== "AJUSTE" && <p className="text-muted">Antes pediu: “{s.previousComment}”</p>}
                    <div className="mt-auto flex flex-wrap gap-1.5">
                      <label className="btn-secondary btn-sm !h-7 !px-2 cursor-pointer"><ImageUp size={13} />Trocar<input type="file" accept={ACCEPT} className="hidden" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(s, f); }} data-testid="replace" /></label>
                      <a href={s.download} className="btn-ghost btn-sm !h-7 !px-2" aria-label="Baixar" title="Baixar"><Download size={13} /></a>
                      {s.newer && <button type="button" className="btn-primary btn-sm !h-7 !px-2" disabled={!!busy} onClick={() => void run(s.id, () => replaceSlide(a.id, s.id, { from: "criador", imageId: s.newer! }), "Versão nova do Criador aplicada.")}><RefreshCw size={12} />Versão nova do Criador</button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <Modal open={drawer} onClose={() => setDrawer(false)} title="Slides arquivados e alterados" size="lg">
        <ul className="max-h-[70vh] space-y-4 overflow-y-auto pr-1" data-testid="archived-list">
          {archived.map((v) => (
            <li key={v.id} className="rounded-2xl border border-line p-3" data-testid="archived-item">
              <div className="flex flex-wrap items-center gap-2 text-sm"><b>{v.label}</b><Badge tone={v.by === "IA" ? "red" : "gray"}>{v.by === "IA" ? "Alterado pela IA" : "Trocado pela equipe"}</Badge><span className="text-xs text-muted">{v.version}ª versão guardada em {fmtDateTime(v.at)}</span></div>
              {v.request && <p className="mt-1.5 whitespace-pre-line break-words text-sm text-muted">Pedido: “{v.request}”</p>}
              <div className="mt-2.5 grid grid-cols-2 gap-3">
                {([["Antes (arquivado)", v.before], ["Depois", v.after]] as const).map(([label, src]) => (
                  <figure key={label}>
                    <a href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl bg-surface-2"><Media kind={v.kind} src={src} alt={`${v.label}: ${label}`} loading="lazy" className="mx-auto max-h-72 w-auto max-w-full object-contain" /></a>
                    <figcaption className="mt-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</figcaption>
                  </figure>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Modal>
      <Modal open={!!view} onClose={() => setView(null)} title={view ? slideLabel(view, many) : ""} size="lg">
        {view && <Media kind={view.kind} src={view.url} play className="mx-auto max-h-[70vh] w-auto max-w-full rounded-xl" />}
      </Modal>
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask === "delete" ? "Excluir esta aprovação?" : ask === "close" ? "Encerrar o link?" : "Mandar de volta para o cliente?"} size="sm">
        <p className="text-sm text-muted">
          {ask === "delete" && "As imagens enviadas, as respostas e o link são apagados. Não dá para desfazer."}
          {ask === "close" && "O cliente deixa de conseguir abrir o link. As respostas continuam guardadas aqui."}
          {ask === "reopen" && (!changes.length ? "O mesmo link volta a valer. O que já foi aprovado continua aprovado." : prepared ? `${prepared} slide(s) vão com a arte nova da IA (a antiga fica guardada).${changes.length > prepared ? ` ${changes.length - prepared} continuam com a imagem antiga.` : ""} O cliente recebe o link de reaprovação.` : `${changes.length} slide(s) com ajuste ainda estão com a imagem antiga. Eles voltam para o cliente responder com o pedido anterior à vista.`)}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setAsk(null)}>Cancelar</button>
          <button type="button" className="btn-primary btn-sm" disabled={!!busy} data-testid="confirm"
            onClick={() => void (ask === "delete" ? run("ask", () => deleteApproval(a.id), "Aprovação excluída.", () => router.push("/aprovacoes")) : ask === "close" ? run("ask", () => closeApproval(a.id), "Link encerrado.") : resend())}>
            {busy === "ask" && <Loader2 size={14} className="animate-spin" />}{ask === "delete" ? "Excluir" : ask === "close" ? "Encerrar" : "Reenviar"}
          </button>
        </div>
      </Modal>
    </div>
  );
}

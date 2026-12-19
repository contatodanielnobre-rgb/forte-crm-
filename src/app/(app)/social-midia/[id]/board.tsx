"use client";
/* Tela da equipe: dados da campanha, link/mensagem para o grupo do WhatsApp e as 4 semanas de cada etapa,
   com a resposta do cliente em cada uma. */
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Eye, FileText, FolderOpen, ImagePlus, Loader2, MessageSquareText, PencilLine, Save, Trash2, UserCheck, X } from "lucide-react";
import { Badge, Modal, SubmitButton } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { useToast } from "@/components/toast";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CAPTION_MAX, CONTENT_MAX, isVideoPath, MEDIA_MAX, TITLE_MAX, type Media, DECISION_LABEL, DECISION_TONE, STAGE_LABEL, STATE_LABEL, STATE_TONE, socialPath, stageSummary, whatsappText, type Decision, type Stage, type StageState } from "@/lib/social/shared";
import { copyText } from "../../aprovacoes/copy-link";
import { ACCEPT, ACCEPT_HINT, accepted, uploadAll } from "../../aprovacoes/upload";
import { deleteSocialCampaign, markSocialSent, saveSocialItem, updateSocialCampaign } from "../actions";
import { CampaignFields, type Option } from "../form-fields";
import { KindSelect } from "../nova/form";

interface Campaign { id: string; token: string; clientId: string | null; clientName: string; name: string; responsibleId: string | null; notice: string | null; reviewer: string | null; reviewedAt: string | null; responsible: string | null; viewedAt: string | null; scriptSentAt: string | null; deliverySentAt: string | null; createdAt: string; script: StageState; delivery: StageState }
interface Item { id: string; stage: Stage; week: number; kind: string; content: string | null; driveUrl: string | null; title: string | null; caption: string | null; media: Media[]; decision: Decision; comment: string | null; previousComment: string | null; decidedAt: string | null }

const Thumbs = React.createContext<Record<string, string>>({});

export function Board({ campaign: c, items, clients, users, base, fresh, thumbs }: { campaign: Campaign; items: Item[]; clients: Option[]; users: Option[]; base: string; fresh: boolean; thumbs: Record<string, string> }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  return (
    <Thumbs.Provider value={thumbs}>
    <div className="space-y-5" data-testid="social-board">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{c.clientName}</p>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">{c.name}</h1>
          <p className="mt-1 text-sm text-muted">Responsável: <b className="text-fg">{c.responsible ?? "—"}</b>{c.viewedAt ? ` · cliente abriu o link ${fmtRelative(c.viewedAt)}` : " · cliente ainda não abriu o link"}</p>
          {c.reviewer && c.reviewedAt && <p className="mt-1 flex items-center gap-1.5 text-sm text-muted" data-testid="social-reviewer"><UserCheck size={14} className="text-emerald-500" />Última avaliação: <b className="text-fg">{c.reviewer}</b> · {fmtRelative(c.reviewedAt)}</p>}
        </div>
        <div className="flex gap-2">
          <a href={socialPath(c.token)} target="_blank" rel="noreferrer" className="btn-secondary btn-sm"><Eye size={14} />Ver como cliente</a>
          <button className="btn-secondary btn-sm" onClick={() => setEditing(true)} data-testid="social-edit"><PencilLine size={14} />Editar dados</button>
          <ActionButton className="btn-danger btn-sm" confirm={`Excluir a campanha "${c.name}"? O link do cliente deixa de funcionar.`} action={async () => { await deleteSocialCampaign(c.id); router.push("/social-midia"); }}><Trash2 size={14} /></ActionButton>
        </div>
      </div>

      {fresh && <div className="card border-emerald-500/30 bg-emerald-500/5 p-4 text-sm" data-testid="social-fresh"><b>Campanha criada!</b> Agora toque em <b>Copiar mensagem do roteiro</b> e cole no grupo do WhatsApp do cliente. Quando ele responder, aparece aqui e no sininho.</div>}

      <Modal open={editing} onClose={() => setEditing(false)} title="Dados da campanha">
        <ActionForm action={updateSocialCampaign.bind(null, c.id)} onDone={() => setEditing(false)} className="space-y-4">
          <CampaignFields clients={clients} users={users} initial={c} />
          <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
        </ActionForm>
      </Modal>

      {(["ROTEIRO", "ENTREGA"] as Stage[]).map((stage) => (
        <StageCard key={stage} stage={stage} c={c} items={items.filter((i) => i.stage === stage)} base={base} />
      ))}
    </div>
    </Thumbs.Provider>
  );
}

function StageCard({ stage, c, items, base }: { stage: Stage; c: Campaign; items: Item[]; base: string }) {
  const toast = useToast(); const router = useRouter();
  const state = stage === "ROTEIRO" ? c.script : c.delivery, sentAt = stage === "ROTEIRO" ? c.scriptSentAt : c.deliverySentAt;
  const sum = stageSummary(items, stage);
  async function copy(kind: "msg" | "link") {
    const link = (base || window.location.origin) + socialPath(c.token, stage);
    const ok = await copyText(kind === "msg" ? whatsappText(stage, c, link) : link);
    toast.push(ok ? (kind === "msg" ? "Mensagem copiada. Cole no grupo do WhatsApp do cliente." : "Link copiado.") : "Não consegui copiar.", ok ? "success" : "error");
    if (ok && kind === "msg") { await markSocialSent(c.id, stage).catch(() => {}); router.refresh(); }
  }
  return (
    <section className="card" data-testid={`stage-${stage}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">{stage === "ROTEIRO" ? <FileText size={16} className="text-brand" /> : <FolderOpen size={16} className="text-brand" />}{STAGE_LABEL[stage]}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>{sum.total > 0 && <span>{sum.ok} de {sum.total} aprovados{sum.change ? ` · ${sum.change} ${sum.change > 1 ? "alterações" : "alteração"}` : ""}</span>}{sentAt && <span>· enviado em {fmtDateTime(sentAt)}</span>}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary btn-sm" disabled={!sum.total} onClick={() => copy("link")}><Copy size={14} />Copiar link</button>
          <button className="btn-primary btn-sm" disabled={!sum.total} onClick={() => copy("msg")} data-testid={`copy-msg-${stage}`}><MessageSquareText size={14} />Copiar mensagem {stage === "ROTEIRO" ? "do roteiro" : "da entrega"}</button>
        </div>
      </div>
      {!sum.total && <p className="px-4 pt-3 text-sm text-muted">{stage === "ROTEIRO" ? "Escreva o roteiro de pelo menos uma semana para liberar o envio." : "Envie as artes (ou cole o link do Drive) de pelo menos uma semana para liberar a entrega."}</p>}
      <div className="grid gap-4 p-4 md:grid-cols-2">
        {items.map((i) => <WeekCard key={i.id} item={i} />)}
      </div>
    </section>
  );
}

function WeekCard({ item: i }: { item: Item }) {
  const filled = i.stage === "ENTREGA" ? !!i.driveUrl || i.media.length > 0 : !!i.content?.trim();
  return (
    <ActionForm action={saveSocialItem.bind(null, i.id)} success="Semana salva." className={cn("rounded-xl border p-4 space-y-3", i.decision === "AJUSTE" ? "border-brand/40 bg-brand/5" : i.decision === "APROVADO" ? "border-emerald-500/30" : "border-line")}>
      <div className="flex items-center justify-between gap-2" data-testid="week-card" data-decision={i.decision}>
        <p className="flex items-center gap-2 text-sm font-semibold">Semana {i.week}<KindSelect name="kind" value={i.kind} /></p>
        {filled ? <Badge tone={DECISION_TONE[i.decision]}>{i.decision === "APROVADO" && <Check size={12} />}{DECISION_LABEL[i.decision]}</Badge> : <Badge>Em branco</Badge>}
      </div>
      {i.decision === "AJUSTE" && i.comment && <div className="rounded-lg bg-brand/10 p-3 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-brand">Pedido do cliente{i.decidedAt ? ` · ${fmtRelative(i.decidedAt)}` : ""}</p><p className="mt-1 whitespace-pre-wrap">{i.comment}</p><p className="mt-2 text-xs text-muted">Corrija abaixo e salve: a semana volta para o cliente aprovar de novo.</p></div>}
      {i.decision === "PENDENTE" && i.previousComment && <p className="text-xs text-muted">Pedido anterior: “{i.previousComment}”</p>}
      <input name="title" className="input" defaultValue={i.title ?? ""} maxLength={TITLE_MAX} placeholder={i.stage === "ROTEIRO" ? `Título (opcional) · ex.: Roteiro 1 · Passageiro` : `Título do post (opcional) · ex.: Post 1 · Lançamento`} data-testid="item-title" />
      {i.stage === "ENTREGA" && <MediaField initial={i.media} />}
      {i.stage === "ENTREGA" && (
        <div className="flex gap-2">
          <input name="driveUrl" className="input" defaultValue={i.driveUrl ?? ""} placeholder="Link do Drive com o material" data-testid="item-drive" />
          {i.driveUrl && <a href={i.driveUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm shrink-0" title="Abrir no Drive"><ExternalLink size={14} /></a>}
        </div>
      )}
      <textarea name="content" className={cn("input", i.stage === "ROTEIRO" ? "!min-h-[160px]" : "!min-h-[60px]")} maxLength={CONTENT_MAX} defaultValue={i.content ?? ""} placeholder={i.stage === "ROTEIRO" ? `Roteiro / conteúdo da semana ${i.week}` : "Descrição do post para o cliente (opcional) · ex.: Carrossel de 4 slides, passo a passo"} data-testid="item-content" />
      {i.stage === "ENTREGA" && <textarea name="caption" className="input !min-h-[110px]" maxLength={CAPTION_MAX} defaultValue={i.caption ?? ""} placeholder="Legenda sugerida do post" data-testid="item-caption" />}
      <div className="flex justify-end"><SubmitButton className="btn-secondary btn-sm"><Save size={14} />Salvar</SubmitButton></div>
    </ActionForm>
  );
}

/** artes e vídeos da semana: envia do computador, mostra a ordem do carrossel e permite tirar */
function MediaField({ initial }: { initial: Media[] }) {
  const thumbs = React.useContext(Thumbs);
  const toast = useToast();
  const [list, setList] = React.useState<(Media & { preview?: string })[]>(initial);
  const [busy, setBusy] = React.useState<null | { done: number; total: number }>(null);
  const input = React.useRef<HTMLInputElement>(null);
  async function add(files: File[]) {
    const ok = files.filter(accepted).slice(0, MEDIA_MAX - list.length);
    if (ok.length < files.length) toast.push(ACCEPT_HINT, "error");
    if (!ok.length) return;
    setBusy({ done: 0, total: ok.length });
    try {
      const up = await uploadAll(ok, (done) => setBusy({ done, total: ok.length }));
      setList((l) => [...l, ...up.map((u, n) => ({ ...u, preview: URL.createObjectURL(ok[n]) }))]);
      toast.push("Artes enviadas. Toque em Salvar para mandar para o cliente.");
    } catch (e) { toast.push((e as Error).message || "Não consegui enviar.", "error"); }
    finally { setBusy(null); if (input.current) input.current.value = ""; }
  }
  return (
    <div className="space-y-2" data-testid="item-media">
      <input type="hidden" name="media" value={JSON.stringify(list.map(({ path, width, height }) => ({ path, width, height })))} />
      {list.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {list.map((m, n) => {
            const src = m.preview ?? thumbs[m.path];
            return (
              <div key={m.path} className="relative shrink-0">
                {isVideoPath(m.path)
                  ? <video src={src} className="h-28 w-auto rounded-lg border border-line bg-black" muted playsInline />
                  // eslint-disable-next-line @next/next/no-img-element
                  : src ? <img src={src} alt={`Arte ${n + 1}`} className="h-28 w-auto rounded-lg border border-line" /> : <div className="grid h-28 w-20 place-items-center rounded-lg border border-line text-xs text-muted">Arte {n + 1}</div>}
                <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white">{n + 1}</span>
                <button type="button" title="Tirar esta arte" onClick={() => setList((l) => l.filter((x) => x.path !== m.path))} className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white hover:bg-brand"><X size={12} /></button>
              </div>
            );
          })}
        </div>
      )}
      <input ref={input} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => add([...(e.target.files ?? [])])} />
      <button type="button" className="btn-secondary btn-sm w-full" disabled={!!busy || list.length >= MEDIA_MAX} onClick={() => input.current?.click()} data-testid="item-media-add">
        {busy ? <><Loader2 size={14} className="animate-spin" />Enviando {busy.done} de {busy.total}…</> : <><ImagePlus size={14} />{list.length ? "Adicionar mais artes" : "Enviar artes ou vídeos do post"}</>}
      </button>
    </div>
  );
}

"use client";
/* Tela da equipe: dados da campanha, link/mensagem para o grupo do WhatsApp e as 4 semanas de cada etapa,
   com a resposta do cliente em cada uma. */
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Eye, FileText, FolderOpen, MessageSquareText, PencilLine, Save, Trash2 } from "lucide-react";
import { Badge, Modal, SubmitButton } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { useToast } from "@/components/toast";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CONTENT_MAX, DECISION_LABEL, DECISION_TONE, STAGE_LABEL, STATE_LABEL, STATE_TONE, socialPath, stageSummary, whatsappText, type Decision, type Stage, type StageState } from "@/lib/social/shared";
import { copyText } from "../../aprovacoes/copy-link";
import { deleteSocialCampaign, markSocialSent, saveSocialItem, updateSocialCampaign } from "../actions";
import { CampaignFields, type Option } from "../form-fields";

interface Campaign { id: string; token: string; clientId: string | null; clientName: string; name: string; responsibleId: string | null; responsible: string | null; viewedAt: string | null; scriptSentAt: string | null; deliverySentAt: string | null; createdAt: string; script: StageState; delivery: StageState }
interface Item { id: string; stage: Stage; week: number; content: string | null; driveUrl: string | null; decision: Decision; comment: string | null; previousComment: string | null; decidedAt: string | null }

export function Board({ campaign: c, items, clients, users, base, fresh }: { campaign: Campaign; items: Item[]; clients: Option[]; users: Option[]; base: string; fresh: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  return (
    <div className="space-y-5" data-testid="social-board">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{c.clientName}</p>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">{c.name}</h1>
          <p className="mt-1 text-sm text-muted">Responsável: <b className="text-fg">{c.responsible ?? "—"}</b>{c.viewedAt ? ` · cliente abriu o link ${fmtRelative(c.viewedAt)}` : " · cliente ainda não abriu o link"}</p>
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
      {!sum.total && <p className="px-4 pt-3 text-sm text-muted">{stage === "ROTEIRO" ? "Escreva o roteiro de pelo menos uma semana para liberar o envio." : "Cole o link do Drive de pelo menos uma semana para liberar a entrega."}</p>}
      <div className="grid gap-4 p-4 md:grid-cols-2">
        {items.map((i) => <WeekCard key={i.id} item={i} />)}
      </div>
    </section>
  );
}

function WeekCard({ item: i }: { item: Item }) {
  const filled = i.stage === "ENTREGA" ? !!i.driveUrl : !!i.content?.trim();
  return (
    <ActionForm action={saveSocialItem.bind(null, i.id)} success="Semana salva." className={cn("rounded-xl border p-4 space-y-3", i.decision === "AJUSTE" ? "border-brand/40 bg-brand/5" : i.decision === "APROVADO" ? "border-emerald-500/30" : "border-line")}>
      <div className="flex items-center justify-between gap-2" data-testid="week-card" data-decision={i.decision}>
        <p className="text-sm font-semibold">Semana {i.week}</p>
        {filled ? <Badge tone={DECISION_TONE[i.decision]}>{i.decision === "APROVADO" && <Check size={12} />}{DECISION_LABEL[i.decision]}</Badge> : <Badge>Em branco</Badge>}
      </div>
      {i.decision === "AJUSTE" && i.comment && <div className="rounded-lg bg-brand/10 p-3 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-brand">Pedido do cliente{i.decidedAt ? ` · ${fmtRelative(i.decidedAt)}` : ""}</p><p className="mt-1 whitespace-pre-wrap">{i.comment}</p><p className="mt-2 text-xs text-muted">Corrija abaixo e salve: a semana volta para o cliente aprovar de novo.</p></div>}
      {i.decision === "PENDENTE" && i.previousComment && <p className="text-xs text-muted">Pedido anterior: “{i.previousComment}”</p>}
      {i.stage === "ENTREGA" && (
        <div className="flex gap-2">
          <input name="driveUrl" className="input" defaultValue={i.driveUrl ?? ""} placeholder="Link do Drive com o material" data-testid="item-drive" />
          {i.driveUrl && <a href={i.driveUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm shrink-0" title="Abrir no Drive"><ExternalLink size={14} /></a>}
        </div>
      )}
      <textarea name="content" className={cn("input", i.stage === "ROTEIRO" ? "!min-h-[160px]" : "!min-h-[60px]")} maxLength={CONTENT_MAX} defaultValue={i.content ?? ""} placeholder={i.stage === "ROTEIRO" ? `Roteiro / conteúdo da semana ${i.week}` : "Recado para o cliente (opcional)"} data-testid="item-content" />
      <div className="flex justify-end"><SubmitButton className="btn-secondary btn-sm"><Save size={14} />Salvar</SubmitButton></div>
    </ActionForm>
  );
}

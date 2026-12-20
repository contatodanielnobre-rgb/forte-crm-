"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { FileText, FolderOpen, Loader2 } from "lucide-react";
import { useToast } from "@/components/toast";
import { CONTENT_MAX, KIND_LABEL, KINDS, WEEKS } from "@/lib/social/shared";
import { createSocialCampaign } from "../actions";
import { CampaignFields, type Option } from "../form-fields";

export function NewCampaignForm({ clients, users, initial }: { clients: Option[]; users: Option[]; initial: React.ComponentProps<typeof CampaignFields>["initial"] }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = React.useTransition();
  return (
    <form className="space-y-4" data-testid="social-form" action={(fd) => start(async () => {
      const res = await createSocialCampaign(fd);
      if (res.error || !res.id) { toast.push(res.error ?? "Não consegui criar.", "error"); return; }
      toast.push("Campanha criada.");
      router.push(`/social-midia/${res.id}?novo=1`);
    })}>
      <div className="card p-5"><CampaignFields clients={clients} users={users} initial={initial} /></div>
      <div className="card p-5">
        <h2 className="flex items-center gap-2 font-semibold"><FileText size={16} className="text-brand" />Etapa 1 · Roteiro (conteúdo da semana)</h2>
        <p className="mt-1 text-sm text-muted">O cliente lê cada semana e aprova ou pede alteração. Semana em branco não aparece para ele.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {WEEKS.map((w) => (
            <div key={w}><div className="flex items-center justify-between gap-2"><label className="label" htmlFor={`r${w}`}>Semana {w}</label><KindSelect name={`ROTEIRO-${w}-kind`} /></div>
              <textarea id={`r${w}`} name={`ROTEIRO-${w}-content`} className="input !min-h-[140px]" maxLength={CONTENT_MAX} placeholder={`Roteiro / conteúdo da semana ${w}`} data-testid={`roteiro-${w}`} /></div>
          ))}
        </div>
      </div>
      <details className="card p-5">
        <summary className="flex cursor-pointer items-center gap-2 font-semibold"><FolderOpen size={16} className="text-brand" />Etapa 2 · Entrega do material (opcional agora)</summary>
        <p className="mt-1 text-sm text-muted">Cole o link do Drive com o material pronto de cada semana. O cliente abre o link e aprova ou pede alteração.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {WEEKS.map((w) => (
            <div key={w} className="space-y-2"><div className="flex items-center justify-between gap-2"><label className="label" htmlFor={`d${w}`}>Semana {w}</label><KindSelect name={`ENTREGA-${w}-kind`} /></div>
              <input id={`d${w}`} name={`ENTREGA-${w}-drive`} className="input" placeholder="Link do Drive (opcional: as artes podem ser enviadas depois, na campanha)" data-testid={`drive-${w}`} />
              <textarea name={`ENTREGA-${w}-content`} className="input !min-h-[60px]" maxLength={CONTENT_MAX} placeholder="Recado para o cliente (opcional)" /></div>
          ))}
        </div>
      </details>
      <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={pending} data-testid="social-create">{pending && <Loader2 size={16} className="animate-spin" />}Criar campanha</button></div>
    </form>
  );
}

export function KindSelect({ name, value }: { name: string; value?: string }) {
  return (
    <select name={name} defaultValue={value ?? "POST"} className="input !h-8 !w-auto !py-0 text-xs" aria-label="Tipo de conteúdo" data-testid="item-kind">
      {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
    </select>
  );
}

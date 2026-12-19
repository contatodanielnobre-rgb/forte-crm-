"use client";
/* Campos da campanha: cliente (da lista ou digitado), nome da campanha e responsável. */
import * as React from "react";

export interface Option { id: string; name: string }

export function CampaignFields({ clients, users, initial }: { clients: Option[]; users: Option[]; initial?: { clientId: string | null; clientName: string; name: string; responsibleId: string | null; notice?: string | null } }) {
  const [clientId, setClientId] = React.useState(initial?.clientId ?? "");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor="soc-client">Cliente</label>
        <select id="soc-client" name="clientId" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)} data-testid="soc-client">
          <option value="">Outro (digitar o nome)</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {!clientId && <input name="clientName" className="input mt-2" placeholder="Nome do cliente" defaultValue={initial?.clientId ? "" : initial?.clientName} maxLength={160} required data-testid="soc-client-name" />}
      </div>
      <div>
        <label className="label" htmlFor="soc-resp">Responsável</label>
        <select id="soc-resp" name="responsibleId" className="input" defaultValue={initial?.responsibleId ?? ""} data-testid="soc-responsible">
          <option value="">Sem responsável</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="soc-name">Nome da campanha</label>
        <input id="soc-name" name="name" className="input" placeholder="Ex.: Campanha de Dezembro · Natal" defaultValue={initial?.name} maxLength={160} required data-testid="soc-name" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="soc-notice">Aviso para o cliente <span className="font-normal text-muted">(opcional, aparece no topo da página de aprovação)</span></label>
        <textarea id="soc-notice" name="notice" className="input !min-h-[70px]" placeholder="Ex.: Antes de publicar, o prêmio e as regras precisam de validação jurídica." defaultValue={initial?.notice ?? ""} maxLength={600} data-testid="soc-notice" />
      </div>
    </div>
  );
}

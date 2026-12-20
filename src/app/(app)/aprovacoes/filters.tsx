"use client";
/* Filtros da lista de aprovações: cliente, artes ou vídeo e período. Cada mudança vai para o endereço,
   então a tela filtrada pode ser salva nos favoritos ou mandada para alguém da equipe. */
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange, LayoutGrid, List, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ClientOption { value: string; label: string }

const PERIODS: [string, string][] = [["", "Qualquer data"], ["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["mes", "Este mês"], ["outro", "Escolher datas"]];

const MATERIALS: [string, string][] = [["", "Artes e vídeos"], ["artes", "Só artes"], ["video", "Só vídeos"]];

/** materials: as opções do filtro de material (a tela de Social Mídia usa Reels, Carrosséis e Posts) */
export function Filters({ clients, materials = MATERIALS }: { clients: ClientOption[]; materials?: [string, string][] }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = React.useTransition();
  const get = (k: string) => params.get(k) ?? "";
  const custom = !!(get("de") || get("ate")) && !get("periodo");
  const [showDates, setShowDates] = React.useState(custom);

  const set = (changes: Record<string, string>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) { if (v) q.set(k, v); else q.delete(k); }
    start(() => router.push(`${path}${q.size ? `?${q}` : ""}`, { scroll: false }));
  };
  const period = (v: string) => {
    if (v === "outro") { setShowDates(true); set({ periodo: "" }); return; }
    setShowDates(false);
    set({ periodo: v, de: "", ate: "" });
  };
  const active = ["cliente", "tipo", "periodo", "de", "ate"].some((k) => get(k));
  const view = get("ver") === "lista" ? "lista" : "cartoes";

  return (
    <div className={cn("card mb-4 flex flex-wrap items-end gap-3 p-3 transition-opacity", pending && "opacity-60")} data-testid="approval-filters">
      <div className="min-w-[200px] flex-1">
        <label className="label" htmlFor="f-cliente">Cliente</label>
        <select id="f-cliente" className="input" value={get("cliente")} onChange={(e) => set({ cliente: e.target.value })} data-testid="filter-client">
          <option value="">Todos os clientes</option>
          {clients.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div className="min-w-[160px]">
        <label className="label" htmlFor="f-tipo">Material</label>
        <select id="f-tipo" className="input" value={get("tipo")} onChange={(e) => set({ tipo: e.target.value })} data-testid="filter-kind">
          {materials.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="min-w-[170px]">
        <label className="label" htmlFor="f-periodo">{materials === MATERIALS ? "Data de envio" : "Data da campanha"}</label>
        <select id="f-periodo" className="input" value={showDates ? "outro" : get("periodo")} onChange={(e) => period(e.target.value)} data-testid="filter-period">
          {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {showDates && (
        <div className="flex items-end gap-2">
          <div><label className="label" htmlFor="f-de">De</label><input id="f-de" type="date" className="input" value={get("de")} max={get("ate") || undefined} onChange={(e) => set({ de: e.target.value, periodo: "" })} data-testid="filter-from" /></div>
          <div><label className="label" htmlFor="f-ate">Até</label><input id="f-ate" type="date" className="input" value={get("ate")} min={get("de") || undefined} onChange={(e) => set({ ate: e.target.value, periodo: "" })} data-testid="filter-to" /></div>
          <CalendarRange size={18} className="mb-2.5 text-muted" />
        </div>
      )}
      {active && <button type="button" className="btn-ghost btn-sm mb-0.5" onClick={() => { setShowDates(false); set({ cliente: "", tipo: "", periodo: "", de: "", ate: "" }); }} data-testid="filter-clear"><X size={14} />Limpar filtros</button>}
      <div className="ml-auto flex rounded-xl bg-surface-2 p-1 text-sm">
        {([["cartoes", "Cartões", LayoutGrid], ["lista", "Lista", List]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => set({ ver: k === "lista" ? "lista" : "" })} aria-pressed={view === k} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition", view === k ? "bg-surface font-medium shadow-sm" : "text-muted")} data-testid={`view-${k}`}><Icon size={14} />{label}</button>
        ))}
      </div>
    </div>
  );
}

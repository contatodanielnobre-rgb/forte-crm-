"use client";
/* Aba "Do Paper": lista os artboards do arquivo aberto no Paper, mostra prévias e importa os escolhidos em PNG. */
import * as React from "react";
import Link from "next/link";
import { Check, CheckCheck, Download, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PaperFile { nodeId: string; path: string; width: number; height: number; url: string }
interface Board { id: string; name: string; width?: number; height?: number }

async function call<T>(body: object): Promise<T> {
  const r = await fetch("/api/paper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(75_000) });
  const j = await r.json().catch(() => ({ ok: false, error: "O servidor não respondeu direito." }));
  if (!j.ok) throw new Error(j.error || "O Paper não respondeu.");
  return j as T;
}

export function PaperPicker({ connected, canSettings, onImport }: { connected: boolean; canSettings: boolean; onImport: (files: PaperFile[], title: string) => void }) {
  const [boards, setBoards] = React.useState<Board[] | null>(null);
  const [previews, setPreviews] = React.useState<Record<string, string | null>>({});
  const [picked, setPicked] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [error, setError] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true); setError(""); setPicked([]); setPreviews({});
    try {
      const r = await call<{ artboards: Board[] }>({ op: "artboards" });
      setBoards(r.artboards);
      // prévias aos poucos (3 por vez) para não travar o Paper
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(3, r.artboards.length) }, async () => {
        while (next < r.artboards.length) {
          const b = r.artboards[next++];
          const url = await call<{ url: string }>({ op: "previa", nodeId: b.id }).then((x) => x.url).catch(() => null);
          setPreviews((p) => ({ ...p, [b.id]: url }));
        }
      }));
    } catch (e) { setError(e instanceof Error ? e.message : "O Paper não respondeu."); }
    setLoading(false);
  }, []);
  React.useEffect(() => { if (connected) void load(); }, [connected, load]);

  if (!connected) return (
    <p className="mt-4 rounded-2xl bg-surface-2 p-6 text-center text-sm text-muted">O Paper ainda não está conectado ao CRM. {canSettings ? <Link href="/configuracoes?s=integracoes" className="font-medium text-brand">Conectar agora</Link> : "Peça a um administrador para conectar em Configurações → Integrações."}</p>
  );

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const all = !!boards?.length && picked.length === boards.length;
  const doImport = async () => {
    if (!picked.length || importing) return;
    setImporting(true); setError("");
    try {
      const order = boards!.filter((b) => picked.includes(b.id)).map((b) => b.id); // na ordem do arquivo
      const r = await call<{ files: PaperFile[] }>({ op: "importar", nodeIds: order });
      const first = boards!.find((b) => b.id === order[0]);
      onImport(r.files, order.length === 1 ? first?.name ?? "" : "");
      setPicked([]);
    } catch (e) { setError(e instanceof Error ? e.message : "Não consegui importar do Paper."); }
    setImporting(false);
  };

  return (
    <div className="mt-4 space-y-3" data-testid="paper-picker">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted">Marque os artboards na ordem do carrossel. Eles entram como um carrossel novo, em PNG.</p>
        <button type="button" className="btn-ghost btn-sm" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={cn(loading && "animate-spin")} />Atualizar</button>
        {!!boards?.length && <button type="button" className={cn("btn-sm", all ? "btn-primary" : "btn-secondary")} onClick={() => setPicked(all ? [] : boards.map((b) => b.id))}>{all ? <Check size={14} /> : <CheckCheck size={14} />}{all ? "Todos marcados" : "Marcar todos"}</button>}
      </div>
      {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
      {loading && !boards && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" />Abrindo o Paper…</p>}
      {boards && !boards.length && !loading && <p className="rounded-2xl bg-surface-2 p-6 text-center text-sm text-muted">Nenhum artboard encontrado no arquivo aberto no Paper. Abra o arquivo das artes no Paper{canSettings ? " ou defina o arquivo em Configurações → Integrações" : ""} e clique em Atualizar.</p>}
      {!!boards?.length && <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {boards.map((b) => {
          const n = picked.indexOf(b.id), on = n >= 0, src = previews[b.id];
          return (
            <li key={b.id}>
              <button type="button" onClick={() => toggle(b.id)} aria-pressed={on} className={cn("relative block w-full overflow-hidden rounded-xl bg-surface-2 transition", on ? "ring-[3px] ring-brand" : "ring-1 ring-line hover:ring-brand/50")} style={{ aspectRatio: b.width && b.height ? b.width / b.height : 0.8 }} data-testid="paper-board">
                {src ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={src} alt="" className="h-full w-full object-cover" />
                  : <span className="grid h-full w-full place-items-center text-xs text-muted">{src === null ? "sem prévia" : <Loader2 size={16} className="animate-spin" />}</span>}
                <span className={cn("absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white text-[11px] font-semibold", on ? "bg-brand text-white" : "bg-black/35 text-transparent")}>{on ? n + 1 : ""}</span>
              </button>
              <p className="mt-1 truncate text-xs" title={b.name}>{b.name}{b.width && b.height ? <span className="text-muted"> · {b.width}×{b.height}</span> : null}</p>
            </li>
          );
        })}
      </ul>}
      {!!picked.length && <div className="flex justify-end"><button type="button" className="btn-primary btn-sm" onClick={() => void doImport()} disabled={importing} data-testid="paper-import">{importing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{importing ? "Importando do Paper…" : `Importar ${picked.length} ${picked.length === 1 ? "arte" : "artes"}`}</button></div>}
    </div>
  );
}

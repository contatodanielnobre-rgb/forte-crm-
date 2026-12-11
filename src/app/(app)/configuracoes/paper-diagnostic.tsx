"use client";
import * as React from "react";
import { Loader2, Stethoscope } from "lucide-react";

type Diag = { tools: { name: string; params: string[] }[]; info: string; artboards: { id: string; name: string }[] };

/** mostra o que o servidor do Paper oferece: ajuda a conferir a conexão e a ajustar a integração */
export function PaperDiagnostic() {
  const [busy, setBusy] = React.useState(false);
  const [data, setData] = React.useState<Diag | null>(null);
  const [error, setError] = React.useState("");
  const run = async () => {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/paper", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "diagnostico" }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      setData(j);
    } catch (e) { setError(e instanceof Error ? e.message : "O Paper não respondeu."); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy} data-testid="paper-diagnostic">{busy ? <Loader2 size={14} className="animate-spin" /> : <Stethoscope size={14} />}Testar conexão</button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && <div className="rounded-xl bg-surface-2 p-3 text-xs space-y-2">
        <p><b>{data.artboards.length}</b> artboards encontrados no arquivo aberto{data.artboards.length ? `: ${data.artboards.slice(0, 8).map((a) => a.name).join(", ")}${data.artboards.length > 8 ? "…" : ""}` : "."}</p>
        <p><b>{data.tools.length}</b> ferramentas: {data.tools.map((x) => x.name).join(", ")}</p>
        <details><summary className="cursor-pointer text-muted">Resposta do Paper (get_basic_info)</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{data.info}</pre></details>
      </div>}
    </div>
  );
}

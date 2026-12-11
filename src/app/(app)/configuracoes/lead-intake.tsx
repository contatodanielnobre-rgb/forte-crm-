"use client";
import * as React from "react";
import { Copy } from "lucide-react";
import { useToast } from "@/components/toast";

/** Campo só-leitura com botão de copiar; a URL completa usa o endereço atual do CRM. */
export function CopyField({ label, path, hint }: { label: string; path: string; hint?: string }) {
  const toast = useToast();
  const [origin, setOrigin] = React.useState("");
  React.useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}${path}`;
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex gap-2"><input readOnly value={url} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} /><button type="button" className="btn-secondary btn-sm h-10 shrink-0" onClick={() => navigator.clipboard?.writeText(url).then(() => toast.push("Copiado!"))}><Copy size={14} />Copiar</button></div>
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}

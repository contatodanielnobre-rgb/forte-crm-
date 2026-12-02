"use client";
import * as React from "react";
import { Copy, Check } from "lucide-react";

/** Botão "Pix copia e cola" do portal: copia o código para o cliente colar no app do banco. */
export function PixCopy({ code }: { code: string }) {
  const [ok, setOk] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const copy = () => navigator.clipboard?.writeText(code).then(() => { setOk(true); setTimeout(() => setOk(false), 2500); }, () => setOpen(true));
  return (
    <div className="mt-2">
      <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700" data-testid="pix-copy">{ok ? <Check size={12} /> : <Copy size={12} />}{ok ? "Copiado! Cole no app do banco" : "Pagar com Pix"}</button>
      {open && <textarea readOnly value={code} className="mt-2 w-full rounded-lg border border-zinc-200 p-2 font-mono text-[11px]" rows={3} onFocus={(e) => e.currentTarget.select()} />}
    </div>
  );
}

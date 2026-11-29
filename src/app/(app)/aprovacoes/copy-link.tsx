"use client";
import * as React from "react";
import { Check, Link2 } from "lucide-react";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sem permissão: usa o jeito antigo */ }
  const a = document.createElement("textarea"); a.value = text; a.style.position = "fixed"; a.style.opacity = "0";
  document.body.appendChild(a); a.select(); const ok = document.execCommand("copy"); a.remove(); return ok;
}

export function CopyLink({ path, base, className, label = "Copiar link" }: { path: string; base?: string; className?: string; label?: string }) {
  const { push } = useToast();
  const [done, setDone] = React.useState(false);
  return (
    <button type="button" className={cn("btn-primary btn-sm", className)} data-testid="copy-link"
      onClick={async () => { const ok = await copyText((base || window.location.origin) + path); push(ok ? "Link copiado." : "Não consegui copiar o link.", ok ? "success" : "error"); if (ok) { setDone(true); window.setTimeout(() => setDone(false), 2000); } }}>
      {done ? <Check size={14} /> : <Link2 size={14} />}{done ? "Copiado" : label}
    </button>
  );
}

"use client";
/* A chave do reenvio automático: vale para todas as aprovações. */
import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/utils";
import { setAuto, testAgent } from "./api";

export function AutoSwitch({ on, compact, onChange }: { on: boolean; compact?: boolean; onChange?: (on: boolean) => void }) {
  const router = useRouter();
  const { push } = useToast();
  const [value, setValue] = React.useState(on);
  const [busy, setBusy] = React.useState<null | "switch" | "test">(null);
  React.useEffect(() => setValue(on), [on]);

  const flip = async () => {
    const next = !value;
    setBusy("switch"); setValue(next);
    const r = await setAuto(next);
    setBusy(null);
    if (!r.ok) { setValue(!next); push(r.error, "error"); return; }
    onChange?.(next);
    push(next ? "Reenvio automático ligado." : "Reenvio automático desligado: você confere antes de mandar.");
    router.refresh();
  };
  const test = async () => {
    setBusy("test");
    const r = await testAgent();
    setBusy(null);
    push(r.ok ? "IA respondendo: chave e saldo funcionando." : r.error || "A IA não respondeu.", r.ok ? "success" : "error");
  };

  const toggle = (
    <button type="button" role="switch" aria-checked={value} aria-label="Reenvio automático" onClick={() => void flip()} disabled={!!busy} data-testid="auto-switch"
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/25", value ? "bg-brand" : "bg-line")}>
      <span className={cn("absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-white shadow transition-transform duration-300", value && "translate-x-5")}>{busy === "switch" && <Loader2 size={12} className="animate-spin text-brand" />}</span>
    </button>
  );
  if (compact) return <label className="flex items-center gap-2.5 text-sm font-medium">{value ? "Automático" : "Com a minha aprovação"}{toggle}</label>;
  return (
    <section className="card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 p-4" data-testid="auto-card">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Sparkles size={18} /></span>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold">Ajustes com IA: {value ? "reenvio automático" : "você aprova antes de reenviar"}</p>
        <p className="text-xs text-muted">{value ? "O cliente pede ajuste, a IA refaz, confere e já abre o link de reaprovação. Se ela tiver dúvida, chama a equipe." : "O cliente pede ajuste, a IA refaz e confere. O link só volta para o cliente quando você tocar em “Mandar a reaprovação”."}</p>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className="btn-ghost btn-sm" onClick={() => void test()} disabled={!!busy} data-testid="agent-test">{busy === "test" && <Loader2 size={13} className="animate-spin" />}Testar a IA</button>
        {toggle}
      </div>
    </section>
  );
}

/* Peças visuais do painel de Tráfego Pago (componentes de servidor, sem estado). */
import { AlertTriangle, CheckCircle2, Clock, Lightbulb, PlugZap, TrendingDown, TrendingUp } from "lucide-react";
import { brl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { delta } from "@/lib/meta-ads/insights";
import type { Funnel } from "@/lib/ads/attribution";

export const fmtNum = (v: number) => v.toLocaleString("pt-BR");
export const fmtPct = (v: number) => `${v.toFixed(2).replace(".", ",")}%`;
export const fmtX = (v: number | null) => (v === null ? "—" : `${v.toFixed(2).replace(".", ",")}x`);

/** Variação vs. período anterior. Verde = melhorou, âmbar = piorou (vermelho é a cor da marca, não sinal de queda).
 *  inverse: custos (CPL, CPA) — cair é bom. neutral: investimento — só informa. */
export function Delta({ now, before, inverse, neutral }: { now: number | null; before: number | null; inverse?: boolean; neutral?: boolean }) {
  const d = delta(now, before);
  if (d === null) return <span className="text-muted">sem base de comparação</span>;
  const good = inverse ? d < 0 : d > 0, Icon = d >= 0 ? TrendingUp : TrendingDown;
  const tone = neutral || Math.abs(d) < 1 ? "text-muted" : good ? "text-emerald-500" : "text-amber-500";
  return <span className={cn("inline-flex items-center gap-1", tone)}><Icon size={12} />{d >= 0 ? "+" : ""}{d.toFixed(0)}% vs. período anterior</span>;
}

export function Metric({ label, value, hint, highlight, help }: { label: string; value: React.ReactNode; hint?: React.ReactNode; highlight?: boolean; help?: string }) {
  return (
    <div className={cn("card p-4 animate-fadeUp", highlight && "border-brand/40 shadow-[0_0_24px_rgb(var(--brand)/0.12)]")} title={help}>
      <p className="text-xs text-muted font-medium">{label}</p>
      <p className="font-semibold tracking-tight tabular-nums mt-1 text-xl sm:text-2xl whitespace-nowrap">{value}</p>
      {hint && <p className="text-xs mt-1 leading-snug">{hint}</p>}
    </div>
  );
}

export type PlatformState = { name: string; detail: string; status: "on" | "off" | "pending" | "soon"; label: string };

export function Platforms({ items }: { items: PlatformState[] }) {
  const tone = { on: "text-emerald-500 bg-emerald-500/10", pending: "text-amber-500 bg-amber-500/10", off: "text-muted bg-surface-2", soon: "text-muted bg-surface-2" } as const;
  const Icon = { on: CheckCircle2, pending: Clock, off: PlugZap, soon: Clock } as const;
  return (
    <section aria-label="Plataformas de anúncios" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
      {items.map((p) => { const I = Icon[p.status]; return (
        <div key={p.name} className={cn("card p-4 flex flex-col gap-1.5", p.status === "on" && "border-brand/30")}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{p.name}</p>
            <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", tone[p.status])}><I size={12} />{p.label}</span>
          </div>
          <p className="text-xs text-muted leading-snug">{p.detail}</p>
        </div>
      ); })}
    </section>
  );
}

/** Anel de retorno: quanto do faturamento é lucro sobre a mídia. */
export function RoiRing({ spend, revenue }: { spend: number; revenue: number }) {
  const r = 70, c = 2 * Math.PI * r;
  const share = revenue > 0 ? Math.max(0, Math.min(1, (revenue - spend) / revenue)) : 0;
  const roiV = spend > 0 && revenue > 0 ? (revenue - spend) / spend : null;
  return (
    <div className="card p-4 flex flex-col gap-4 border-brand/30">
      <h2 className="font-semibold">Retorno do período</h2>
      <div className="relative w-[180px] h-[180px] mx-auto">
        <svg viewBox="0 0 180 180" width="180" height="180" aria-hidden="true">
          <defs><linearGradient id="roi-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="rgb(var(--brand-600))" /><stop offset="1" stopColor="rgb(var(--brand-400))" /></linearGradient></defs>
          <circle cx="90" cy="90" r={r} fill="none" stroke="rgb(var(--surface-2))" strokeWidth="16" />
          <circle cx="90" cy="90" r={r} fill="none" stroke="url(#roi-ring)" strokeWidth="16" strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 90 90)" />
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div><p className="text-xs text-muted">ROI</p><p className="text-3xl font-semibold tabular-nums">{fmtX(roiV)}</p></div>
        </div>
      </div>
      <dl className="text-sm space-y-2">
        <div className="flex justify-between"><dt className="text-muted">Investimento</dt><dd className="font-semibold tabular-nums">{brl(spend)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Faturamento (CRM)</dt><dd className="font-semibold tabular-nums">{brl(revenue)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">Lucro sobre a mídia</dt><dd className={cn("font-semibold tabular-nums", revenue - spend >= 0 ? "text-emerald-500" : "text-amber-500")}>{brl(revenue - spend)}</dd></div>
      </dl>
    </div>
  );
}

export function FunnelCard({ clicks, f, note }: { clicks: number; f: Funnel; note?: string }) {
  const steps = [
    { label: "Cliques", v: clicks }, { label: "Leads no CRM", v: f.received }, { label: "Atendidos", v: f.attended },
    { label: "Avançaram no funil", v: f.advanced }, { label: "Vendas", v: f.won },
  ];
  const max = Math.max(1, ...steps.map((s) => s.v));
  const min = f.avgFirstContactMin;
  return (
    <div className="card p-4" data-testid="trafego-funil">
      <h2 className="font-semibold">Funil Tráfego + CRM</h2>
      <p className="text-xs text-muted mb-3">Do clique à venda: leads deste período que vieram dos anúncios desta conta.</p>
      <div className="space-y-2">
        {steps.map((s, i) => (
          <div key={s.label} className="flex items-center gap-3 text-sm">
            <span className="w-32 shrink-0 text-muted">{s.label}</span>
            <div className="flex-1 h-7 rounded-md bg-surface-2 overflow-hidden"><div className="h-full rounded-md" style={{ width: `${Math.max(s.v ? 3 : 0, (s.v / max) * 100)}%`, background: i === steps.length - 1 ? "rgb(var(--brand-400))" : `rgb(var(--brand) / ${1 - i * 0.12})` }} /></div>
            <strong className="w-16 text-right tabular-nums">{fmtNum(s.v)}</strong>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-4 text-xs">
        <div className="rounded-xl bg-surface-2 p-3"><p className="text-muted">Sem atendimento</p><p className={cn("text-base font-semibold tabular-nums", f.unattended && "text-amber-500")}>{fmtNum(f.unattended)}</p></div>
        <div className="rounded-xl bg-surface-2 p-3"><p className="text-muted">1º atendimento (média)</p><p className="text-base font-semibold tabular-nums">{min === null ? "—" : min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1).replace(".", ",")} h`}</p></div>
        <div className="rounded-xl bg-surface-2 p-3"><p className="text-muted">Conversão comercial</p><p className="text-base font-semibold tabular-nums">{fmtPct(f.conversion)}</p></div>
        <div className="rounded-xl bg-surface-2 p-3"><p className="text-muted">Leads perdidos</p><p className="text-base font-semibold tabular-nums">{fmtNum(f.lost)}</p></div>
      </div>
      {note && <p className="text-xs text-muted mt-3">{note}</p>}
    </div>
  );
}

const TONE_ICON = { red: AlertTriangle, amber: AlertTriangle, green: TrendingUp, blue: Lightbulb } as const;
const TONE_CLASS = { red: "border-amber-500/40 bg-amber-500/10", amber: "border-amber-500/30 bg-amber-500/5", green: "border-brand/30 bg-brand/5", blue: "border-blue-500/30 bg-blue-500/5" } as const;
const TONE_TEXT = { red: "text-amber-500", amber: "text-amber-500", green: "text-brand", blue: "text-blue-500" } as const;

export function InsightItem({ i }: { i: { tone: keyof typeof TONE_ICON; title: string; detail: string; campaign?: string } }) {
  const Icon = TONE_ICON[i.tone];
  return (
    <li className={cn("rounded-xl border p-3", TONE_CLASS[i.tone])}>
      <p className="text-sm font-medium flex items-start gap-2"><Icon size={14} className={cn("mt-0.5 shrink-0", TONE_TEXT[i.tone])} />{i.title}</p>
      {i.campaign && <p className="text-xs text-muted mt-0.5 ml-6">{i.campaign}</p>}
      <p className="text-xs mt-1 ml-6">{i.detail}</p>
    </li>
  );
}

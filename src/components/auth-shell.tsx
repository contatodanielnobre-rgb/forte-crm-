import { BrandLogo } from "@/components/brand-logo";
import { ShieldCheck, Zap, LineChart, Lock } from "lucide-react";

/** Tela de entrada premium (sempre escura): grade animada, brilho vermelho, logo oficial e cartão de vidro. */
export function AuthShell({ eyebrow, title, subtitle, footer, children }: { eyebrow: string; title: React.ReactNode; subtitle: string; footer: string; children: React.ReactNode }) {
  return (
    <div className="dark relative min-h-screen overflow-hidden bg-[#060608] text-white">
      {/* fundo */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 fx-grid" />
        <div className="absolute -top-48 -left-40 w-[640px] h-[640px] rounded-full bg-[#D91E3A]/25 blur-[140px]" />
        <div className="absolute -bottom-56 right-[-10%] w-[560px] h-[560px] rounded-full bg-[#D91E3A]/15 blur-[150px]" />
        <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#D91E3A]/10 to-transparent" />
        <div className="absolute inset-x-0 h-24 bg-gradient-to-b from-transparent via-white/[0.025] to-transparent fx-scan" />
        <svg className="absolute right-[-180px] top-1/2 -translate-y-1/2 w-[720px] h-[720px] opacity-[0.07] fx-spin hidden lg:block" viewBox="0 0 200 200" fill="none" stroke="white">
          <circle cx="100" cy="100" r="96" strokeWidth=".4" /><circle cx="100" cy="100" r="74" strokeWidth=".4" strokeDasharray="2 4" /><circle cx="100" cy="100" r="52" strokeWidth=".4" />
          {Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return <line key={i} x1={100 + Math.cos(a) * 92} y1={100 + Math.sin(a) * 92} x2={100 + Math.cos(a) * 96} y2={100 + Math.sin(a) * 96} strokeWidth=".6" />; })}
        </svg>
      </div>

      <div className="relative z-10 min-h-screen grid lg:grid-cols-[1.1fr_1fr]">
        {/* lado da marca */}
        <div className="flex flex-col justify-between p-6 sm:p-10 lg:p-14">
          <BrandLogo size={34} />
          <div className="hidden lg:block max-w-xl my-12">
            <span className="inline-flex items-center gap-2 h-7 px-3 rounded-full border border-white/10 bg-white/[0.04] text-[11px] font-medium tracking-[0.18em] uppercase text-white/70">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D91E3A] fx-pulse" /> {eyebrow}
            </span>
            <h1 className="mt-6 text-[44px] leading-[1.05] font-semibold tracking-tight">{title}</h1>
            <p className="mt-5 text-base text-white/55 max-w-md">{subtitle}</p>
            <div className="mt-10 grid grid-cols-3 gap-3 max-w-lg">
              {[[Zap, "Tempo real", "Pipeline, chat e agenda"], [LineChart, "Inteligência", "Métricas e SALES COP AI"], [ShieldCheck, "Seguro", "Acesso por perfil"]].map(([I, t, d]) => {
                const Icon = I as typeof Zap;
                return (
                  <div key={t as string} className="fx-glass rounded-2xl p-4 fx-float" style={{ animationDelay: `${(t as string).length * 0.15}s` }}>
                    <Icon size={18} className="text-[#ff3b5c]" />
                    <p className="mt-3 text-sm font-medium">{t as string}</p>
                    <p className="text-[11px] text-white/45 mt-0.5 leading-snug">{d as string}</p>
                  </div>
                );
              })}
            </div>
          </div>
          <p className="hidden lg:flex items-center gap-2 text-xs text-white/35"><Lock size={12} /> {footer}</p>
        </div>

        {/* lado do formulário */}
        <div className="flex items-center justify-center px-5 pb-10 lg:p-10">
          <div className="w-full max-w-[420px] animate-fadeUp">
            <div className="lg:hidden mb-8">
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              <p className="mt-2 text-sm text-white/55">{subtitle}</p>
            </div>
            <div className="relative fx-glass rounded-3xl p-7 sm:p-8">
              <div className="absolute inset-x-10 -top-px h-px bg-gradient-to-r from-transparent via-[#ff3b5c] to-transparent" />
              {children}
            </div>
            <p className="lg:hidden mt-6 flex items-center justify-center gap-2 text-xs text-white/35"><Lock size={12} /> {footer}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

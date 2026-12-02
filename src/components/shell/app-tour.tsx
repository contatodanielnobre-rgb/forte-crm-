"use client";
import * as React from "react";
import { X, ChevronRight, ChevronLeft, Sparkles } from "lucide-react";

const TOUR_KEY = "forte-crm-tour-v1";

const STEPS = [
  {
    title: "Bem-vindo ao FORTE CRM! 🎉",
    description: "Vamos fazer um tour rápido pelas principais funcionalidades. Leva menos de 1 minuto!",
    target: null,
    position: "center",
  },
  {
    title: "Dashboard",
    description: "Visão geral do seu negócio: faturamento, leads, conversões e métricas em tempo real.",
    target: "/dashboard",
    position: "right",
  },
  {
    title: "FORTE CHAT",
    description: "Central de mensagens integrada ao WhatsApp. Atenda leads e clientes sem sair do CRM.",
    target: "/forte-chat",
    position: "right",
  },
  {
    title: "Pipeline de Vendas",
    description: "Acompanhe cada lead pelo funil de vendas em um quadro visual. Arraste e solte para avançar as etapas.",
    target: "/pipeline",
    position: "right",
  },
  {
    title: "Clientes",
    description: "Base completa de clientes com histórico, contratos, pagamentos e toda a jornada registrada.",
    target: "/clientes",
    position: "right",
  },
  {
    title: "Financeiro",
    description: "Controle de receitas, despesas, comissões e relatórios financeiros do seu negócio.",
    target: "/financeiro",
    position: "right",
  },
  {
    title: "SALES COP AI",
    description: "Inteligência artificial que analisa suas vendas, sugere abordagens e ajuda a fechar mais negócios.",
    target: "/sales-cop",
    position: "right",
  },
  {
    title: "Cliente Social Mídia",
    description: "Gerencie a produção de conteúdo para clientes: roteiros, aprovações e entregas organizadas por semana.",
    target: "/social-midia",
    position: "right",
  },
  {
    title: "Afiliados",
    description: "Programa de indicações: cadastre parceiros, acompanhe comissões e gerencie pagamentos automaticamente.",
    target: "/afiliados",
    position: "right",
  },
  {
    title: "Pronto! Você conhece o FORTE CRM 🚀",
    description: "Explore cada seção no menu lateral. Qualquer dúvida, o SALES COP AI está aqui para ajudar. Boas vendas!",
    target: null,
    position: "center",
  },
];

export function AppTour() {
  const [step, setStep] = React.useState(0);
  const [visible, setVisible] = React.useState(false);
  const [targetEl, setTargetEl] = React.useState<DOMRect | null>(null);

  React.useEffect(() => {
    try {
      const done = localStorage.getItem(TOUR_KEY);
      if (!done) setVisible(true);
    } catch {}
  }, []);

  React.useEffect(() => {
    if (!visible) return;
    const current = STEPS[step];
    if (!current.target) { setTargetEl(null); return; }
    const selector = `a[href="${current.target}"]`;
    const el = document.querySelector(selector);
    if (el) setTargetEl(el.getBoundingClientRect());
    else setTargetEl(null);
  }, [step, visible]);

  const close = () => {
    setVisible(false);
    try { localStorage.setItem(TOUR_KEY, "1"); } catch {}
  };

  const next = () => {
    if (step < STEPS.length - 1) setStep((s) => s + 1);
    else close();
  };

  const prev = () => { if (step > 0) setStep((s) => s - 1); };

  if (!visible) return null;

  const current = STEPS[step];
  const isCenter = current.position === "center";
  const isLast = step === STEPS.length - 1;
  const isFirst = step === 0;

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 z-[9998] bg-black/60 backdrop-blur-sm" onClick={close} />

      {/* Highlight do item do menu */}
      {targetEl && (
        <div
          className="fixed z-[9999] rounded-lg ring-2 ring-brand ring-offset-2 ring-offset-transparent pointer-events-none transition-all duration-300"
          style={{
            top: targetEl.top - 4,
            left: targetEl.left - 4,
            width: targetEl.width + 8,
            height: targetEl.height + 8,
          }}
        />
      )}

      {/* Card do tour */}
      <div
        className={`fixed z-[10000] w-[320px] bg-[#111113] border border-white/10 rounded-2xl shadow-2xl p-5 transition-all duration-300 ${
          isCenter
            ? "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
            : targetEl
            ? ""
            : "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        }`}
        style={
          !isCenter && targetEl
            ? {
                top: Math.min(targetEl.top, window.innerHeight - 220),
                left: targetEl.right + 16,
              }
            : {}
        }
      >
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-brand" />
            <span className="text-[11px] text-white/40 uppercase tracking-widest font-medium">
              Tour · {step + 1}/{STEPS.length}
            </span>
          </div>
          <button onClick={close} className="text-white/40 hover:text-white transition">
            <X size={16} />
          </button>
        </div>

        {/* Conteúdo */}
        <h3 className="text-white font-semibold text-base mb-1.5">{current.title}</h3>
        <p className="text-white/60 text-sm leading-relaxed">{current.description}</p>

        {/* Progress dots */}
        <div className="flex gap-1.5 mt-4 mb-4">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1 rounded-full transition-all duration-300 ${
                i === step ? "bg-brand w-6" : i < step ? "bg-brand/40 w-2" : "bg-white/15 w-2"
              }`}
            />
          ))}
        </div>

        {/* Botões */}
        <div className="flex gap-2">
          {!isFirst && (
            <button
              onClick={prev}
              className="flex items-center gap-1 px-3 py-2 text-sm text-white/60 hover:text-white border border-white/10 rounded-lg transition"
            >
              <ChevronLeft size={15} /> Anterior
            </button>
          )}
          <button
            onClick={next}
            className="flex-1 flex items-center justify-center gap-1 px-3 py-2 text-sm font-medium bg-brand hover:bg-brand/90 text-white rounded-lg transition"
          >
            {isLast ? "Concluir 🎉" : (<>Próximo <ChevronRight size={15} /></>)}
          </button>
        </div>

        {/* Pular */}
        {!isLast && (
          <button onClick={close} className="mt-2 w-full text-center text-[12px] text-white/30 hover:text-white/60 transition">
            Pular tour
          </button>
        )}
      </div>
    </>
  );
}

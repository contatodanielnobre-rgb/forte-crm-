"use client";
import * as React from "react";
import { useActionState } from "react";
import { loginAction } from "../actions";
import { ArrowRight, Check, ChevronRight, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";

function SlideToVerify({ verified, onVerified }: { verified: boolean; onVerified: () => void }) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [x, setX] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const startRef = React.useRef(0);
  const KNOB = 48;
  const max = () => (trackRef.current ? trackRef.current.clientWidth - KNOB - 8 : 0);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (verified) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = e.clientX - x;
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || verified) return;
    setX(Math.min(Math.max(e.clientX - startRef.current, 0), max()));
  };
  const onUp = () => {
    if (!dragging) return;
    setDragging(false);
    if (x >= max() - 4) { setX(max()); onVerified(); } else setX(0);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!verified && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight" || e.key === "End")) { e.preventDefault(); setX(max()); onVerified(); }
  };

  return (
    <div>
      <p className="text-xs font-medium text-white/60 mb-1.5">Arraste o slider até o final para liberar o seu login:</p>
      <div ref={trackRef} className={`relative h-14 rounded-xl border overflow-hidden select-none transition-colors ${verified ? "border-emerald-500/40 bg-emerald-500/10" : "border-white/10 bg-white/[0.03]"}`}>
        <div className={`absolute inset-y-0 left-0 ${verified ? "bg-emerald-500/15" : "bg-gradient-to-r from-[#D91E3A]/25 to-[#ff3b5c]/10"} ${dragging ? "" : "transition-all duration-300"}`} style={{ width: x + KNOB + 4 }} />
        <span className={`absolute inset-0 grid place-items-center text-sm pointer-events-none ${verified ? "text-emerald-300" : "text-white/40"}`}>
          {verified ? "Verificado" : "Deslize para verificar →"}
        </span>
        <div
          role="slider" tabIndex={0} aria-label="Deslize para verificar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={verified ? 100 : 0}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
          className={`absolute top-1 left-1 h-12 rounded-lg grid place-items-center touch-none ${verified ? "bg-emerald-500 text-white cursor-default" : "bg-white text-black cursor-grab active:cursor-grabbing"} ${dragging ? "" : "transition-transform duration-300"}`}
          style={{ width: KNOB, transform: `translateX(${x}px)` }}
        >
          {verified ? <Check size={18} /> : <ChevronRight size={18} />}
        </div>
      </div>
    </div>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const [show, setShow] = React.useState(false);
  const [verified, setVerified] = React.useState(false);
  return (
    <>
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <div>
        <label className="block text-xs font-medium text-white/60 mb-1.5">E-mail</label>
        <div className="relative"><Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" /><input name="email" type="email" className="fx-input" placeholder="voce@fortecompany.com.br" required autoFocus autoComplete="email" /></div>
      </div>
      <div>
        <label className="block text-xs font-medium text-white/60 mb-1.5">Senha</label>
        <div className="relative">
          <Lock size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/35" />
          <input name="password" type={show ? "text" : "password"} className="fx-input pr-12" placeholder="••••••••" required autoComplete="current-password" />
          <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center rounded-lg text-white/40 hover:text-white hover:bg-white/5" aria-label={show ? "Esconder senha" : "Mostrar senha"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
        </div>
      </div>
      <SlideToVerify verified={verified} onVerified={() => setVerified(true)} />
      {state?.error && <p className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">{state.error}</p>}
      <button className="group relative w-full h-12 rounded-xl font-medium text-sm text-white overflow-hidden bg-gradient-to-r from-[#D91E3A] to-[#ff3b5c] shadow-[0_10px_30px_-8px_rgba(217,30,58,.7)] hover:shadow-[0_14px_40px_-8px_rgba(217,30,58,.9)] transition disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none flex items-center justify-center gap-2" disabled={pending || !verified}>
        <span className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
        {pending ? <><Loader2 size={16} className="animate-spin" /> Entrando...</> : <>Entrar no FORTE CRM <ArrowRight size={16} className="group-hover:translate-x-0.5 transition" /></>}
      </button>
    </form>
    <p className="text-sm text-white/50 text-center mt-6">
      Não tem uma conta? <a href="https://app.expectro.com.br/signup" className="font-semibold text-white hover:text-[#ff3b5c] transition">Cadastre-se</a>
    </p>
    </>
  );
}

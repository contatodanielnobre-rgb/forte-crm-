"use client";
import * as React from "react";
import { useActionState } from "react";
import { loginAction } from "../actions";
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const [show, setShow] = React.useState(false);
  return (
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
      {state?.error && <p className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">{state.error}</p>}
      <button className="group relative w-full h-12 rounded-xl font-medium text-sm text-white overflow-hidden bg-gradient-to-r from-[#D91E3A] to-[#ff3b5c] shadow-[0_10px_30px_-8px_rgba(217,30,58,.7)] hover:shadow-[0_14px_40px_-8px_rgba(217,30,58,.9)] transition disabled:opacity-60 flex items-center justify-center gap-2" disabled={pending}>
        <span className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 bg-gradient-to-r from-transparent via-white/25 to-transparent" />
        {pending ? <><Loader2 size={16} className="animate-spin" /> Entrando...</> : <>Entrar no FORTE CRM <ArrowRight size={16} className="group-hover:translate-x-0.5 transition" /></>}
      </button>
    </form>
  );
}

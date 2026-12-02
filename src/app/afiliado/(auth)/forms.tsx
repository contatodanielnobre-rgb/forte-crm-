"use client";
import Link from "next/link";
import { useActionState } from "react";
import { LogIn, UserPlus } from "lucide-react";
import { affiliateLogin, affiliateSignup } from "../actions";

export function LoginForm({ allowSignup }: { allowSignup: boolean }) {
  const [state, action, pending] = useActionState(affiliateLogin, undefined);
  return (
    <form action={action} className="space-y-4">
      <div><label className="label">E-mail</label><input key={state?.values?.email} name="email" type="email" className="input" defaultValue={state?.values?.email} required autoFocus /></div>
      <div><label className="label">Senha</label><input name="password" type="password" className="input" required /></div>
      {state?.error && <p className="text-sm text-red-600 bg-red-600/10 rounded-xl px-3 py-2">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}><LogIn size={16} /> {pending ? "Entrando..." : "Entrar"}</button>
      {allowSignup && <p className="text-sm text-muted text-center">Ainda não é afiliado? <Link href="/afiliado/cadastro" className="text-brand font-medium">Quero me cadastrar</Link></p>}
    </form>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState(affiliateSignup, undefined);
  const v = (k: string) => state?.values?.[k] ?? "";
  if (state?.ok) return <div className="space-y-4"><p className="text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 rounded-xl px-3 py-3">{state.ok}</p><Link href="/afiliado/entrar" className="btn-secondary w-full">Voltar para entrar</Link></div>;
  return (
    <form action={action} className="space-y-4">
      <div><label className="label">Nome completo</label><input key={"n" + v("name")} name="name" className="input" defaultValue={v("name")} required autoFocus /></div>
      <div><label className="label">E-mail</label><input key={"e" + v("email")} name="email" type="email" className="input" defaultValue={v("email")} required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">WhatsApp</label><input key={"p" + v("phone")} name="phone" className="input" placeholder="(85) 99999-9999" defaultValue={v("phone")} required /></div>
        <div><label className="label">CPF/CNPJ</label><input key={"d" + v("document")} name="document" className="input" defaultValue={v("document")} /></div>
      </div>
      <div><label className="label">Crie uma senha</label><input name="password" type="password" className="input" minLength={8} placeholder="Mín. 8, com letras e números" required /></div>
      {state?.error && <p className="text-sm text-red-600 bg-red-600/10 rounded-xl px-3 py-2">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}><UserPlus size={16} /> {pending ? "Enviando..." : "Enviar cadastro"}</button>
      <p className="text-sm text-muted text-center">Já tem acesso? <Link href="/afiliado/entrar" className="text-brand font-medium">Entrar</Link></p>
    </form>
  );
}

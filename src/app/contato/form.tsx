"use client";
import { useActionState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { submitContact } from "./actions";

export function ContactForm({ source, campaign, tracking }: { source: string | null; campaign: string | null; tracking?: Record<string, string> }) {
  const [state, action, pending] = useActionState(submitContact.bind(null, { source, campaign, tracking }), undefined);
  const v = (k: string) => state?.values?.[k] ?? "";
  if (state?.done) return (
    <div className="text-center py-6 animate-fadeUp" data-testid="contact-done">
      <CheckCircle2 size={44} className="mx-auto text-emerald-500" />
      <p className="text-lg font-semibold mt-3">Recebemos seus dados!</p>
      <p className="text-sm text-muted mt-1">A equipe da Forte Company vai falar com você pelo WhatsApp em breve.</p>
    </div>
  );
  return (
    <form action={action} className="space-y-3">
      <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden />
      <div><label className="label">Seu nome *</label><input key={"name" + v("name")} defaultValue={v("name")} name="name" className="input" required autoFocus /></div>
      <div><label className="label">Empresa</label><input key={"company" + v("company")} defaultValue={v("company")} name="company" className="input" /></div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div><label className="label">WhatsApp *</label><input key={"phone" + v("phone")} defaultValue={v("phone")} name="phone" className="input" placeholder="(85) 99999-9999" required /></div>
        <div><label className="label">E-mail</label><input key={"email" + v("email")} defaultValue={v("email")} name="email" type="email" className="input" /></div>
      </div>
      <div><label className="label">Como podemos ajudar?</label><textarea key={"m" + v("message")} defaultValue={v("message")} name="message" className="input" rows={3} /></div>
      {state?.error && <p className="text-sm text-red-600 bg-red-600/10 rounded-xl px-3 py-2">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}><Send size={16} /> {pending ? "Enviando..." : "Quero falar com a Forte"}</button>
    </form>
  );
}

"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarCheck, CheckCircle2, Clock } from "lucide-react";
import { AGENDA_CONFIG, type DaySlots } from "@/lib/agendar/slots";
import { bookMeeting } from "./actions";

const TZ = "America/Fortaleza";
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const fmtLong = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "long" });
const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTH = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const input = "w-full h-11 px-3.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white placeholder:text-white/30 outline-none focus:border-[#D91E3A] focus:ring-2 focus:ring-[#D91E3A]/25 transition";
const label = "block text-xs font-medium text-white/60 mb-1.5";

export function Booking({ days, origem }: { days: DaySlots[]; origem: string | null }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(bookMeeting.bind(null, { origem }), undefined);
  const [day, setDay] = useState(days[0]?.date ?? null);
  const [slot, setSlot] = useState<string | null>(state?.values?.startAt ?? null);
  const v = (k: string) => state?.values?.[k] ?? "";

  // horário tomado por outra pessoa: recarrega a disponibilidade e volta à escolha
  useEffect(() => { if (state?.error && /indisponível|reservado/.test(state.error)) { setSlot(null); router.refresh(); } }, [state, router]);

  if (state?.done) return (
    <div className="text-center py-10 animate-fadeUp" data-testid="agendar-ok">
      <CheckCircle2 size={52} className="mx-auto text-[#D91E3A]" />
      <p className="text-2xl font-semibold mt-4">Reunião agendada!</p>
      {state.done.when && <p className="mt-2 text-white/80">{state.done.when}</p>}
      <p className="text-sm text-white/60 mt-4 max-w-sm mx-auto">Obrigado. Nossa equipe vai confirmar com você pelo WhatsApp e enviar o link da videochamada antes do horário.</p>
    </div>
  );

  if (!days.length) return (
    <div className="text-center py-10">
      <CalendarCheck size={40} className="mx-auto text-white/40" />
      <p className="mt-3 font-medium">Sem horários livres nos próximos dias</p>
      <p className="text-sm text-white/60 mt-1">Volte amanhã ou fale com a gente pela <a href="/contato?origem=Agendar" className="text-[#E74E6B] underline">página de contato</a>.</p>
    </div>
  );

  const current = days.find((d) => d.date === day) ?? days[0];

  if (slot) return (
    <form action={action} className="space-y-4 animate-fadeUp" data-testid="agendar-form">
      <button type="button" onClick={() => setSlot(null)} className="inline-flex items-center gap-1.5 text-sm text-white/60 hover:text-white"><ArrowLeft size={15} /> Trocar horário</button>
      <div className="rounded-2xl border border-[#D91E3A]/40 bg-[#D91E3A]/10 px-4 py-3 flex items-center gap-3">
        <Clock size={18} className="text-[#E74E6B] shrink-0" />
        <div className="text-sm"><p className="font-semibold first-letter:uppercase">{fmtLong(slot)}</p><p className="text-white/70">{fmtTime(slot)} · {AGENDA_CONFIG.durationMin} minutos · videochamada</p></div>
      </div>
      <input type="hidden" name="startAt" value={slot} />
      <input name="website" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden />
      <div><label className={label} htmlFor="nome">Nome completo *</label><input id="nome" name="nome" defaultValue={v("nome")} className={input} required autoFocus /></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className={label} htmlFor="whatsapp">WhatsApp *</label><input id="whatsapp" name="whatsapp" defaultValue={v("whatsapp")} className={input} placeholder="(84) 99999-9999" inputMode="tel" required /></div>
        <div><label className={label} htmlFor="email">E-mail *</label><input id="email" name="email" type="email" defaultValue={v("email")} className={input} placeholder="voce@empresa.com.br" required /></div>
      </div>
      <div><label className={label} htmlFor="motivo">Motivo do contato *</label><textarea id="motivo" name="motivo" defaultValue={v("motivo")} className={`${input} h-auto py-2.5 min-h-[96px]`} placeholder="Ex.: quero gerar mais leads qualificados para minha loja" required /></div>
      {state?.error && <p className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2" role="alert">{state.error}</p>}
      <button className="w-full h-12 rounded-xl bg-[#D91E3A] hover:bg-[#B5172F] font-semibold transition disabled:opacity-60" disabled={pending}>{pending ? "Agendando..." : "Confirmar agendamento"}</button>
      <p className="text-[11px] text-white/40 text-center">Seus dados são usados apenas para o contato da Forte Company.</p>
    </form>
  );

  return (
    <div data-testid="agendar-horarios">
      <h2 className="text-lg font-semibold">Escolha o melhor dia</h2>
      <p className="text-sm text-white/50 mt-0.5">Horários livres na agenda de nossa equipe</p>
      {state?.error && <p className="mt-3 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2" role="alert">{state.error}</p>}
      <div className="mt-4 flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 snap-x">
        {days.map((d) => {
          const [, m, dd] = d.date.split("-");
          const active = d.date === current.date;
          return (
            <button key={d.date} type="button" onClick={() => setDay(d.date)} className={`snap-start shrink-0 w-[68px] rounded-2xl border py-3 text-center transition ${active ? "bg-[#D91E3A] border-[#D91E3A] shadow-lg shadow-[#D91E3A]/30" : "bg-white/[0.03] border-white/10 hover:border-white/30"}`}>
              <span className={`block text-[11px] uppercase tracking-wider ${active ? "text-white/90" : "text-white/50"}`}>{WEEK[d.weekday]}</span>
              <span className="block text-xl font-bold leading-tight mt-0.5">{dd}</span>
              <span className={`block text-[11px] ${active ? "text-white/90" : "text-white/50"}`}>{MONTH[Number(m) - 1]}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-5 text-sm font-medium first-letter:uppercase">{fmtLong(current.slots[0])}</p>
      <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 gap-2">
        {current.slots.map((s) => (
          <button key={s} type="button" onClick={() => setSlot(s)} className="h-11 rounded-xl border border-white/10 bg-white/[0.03] text-sm font-medium hover:border-[#D91E3A] hover:bg-[#D91E3A]/10 transition">{fmtTime(s)}</button>
        ))}
      </div>
    </div>
  );
}

import Image from "next/image";
import { CalendarCheck, Clock, Video } from "lucide-react";
import { getAvailability } from "@/lib/agendar/service";
import { AGENDA_CONFIG, type DaySlots } from "@/lib/agendar/slots";
import { Booking } from "./booking";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agende uma conversa", description: "Escolha um horário e agende uma conversa com a Forte Company." };

/**
 * FOTO DO DANIEL: salve a foto em public/agendar/daniel-nobre.jpg (quadrada, ~600×600)
 * e troque o valor abaixo para "/agendar/daniel-nobre.jpg". Enquanto for null, aparecem as iniciais.
 */
const FOTO_DANIEL: string | null = "/agendar/daniel-nobre.jpg";

/** Página pública de agendamento. Use ?origem=Instagram para marcar de onde a pessoa veio. */
export default async function AgendarPage({ searchParams }: { searchParams: Promise<{ origem?: string; utm_source?: string }> }) {
  const sp = await searchParams;
  const origem = (sp.origem ?? sp.utm_source ?? "").trim().slice(0, 60) || null;
  let days: DaySlots[] = [];
  let failed = false;
  try { days = (await getAvailability()).days; } catch (e) { console.error("[agendar] disponibilidade", e); failed = true; }

  return (
    <div className="min-h-screen bg-[#0a0a0c] text-white relative overflow-hidden">
      <div className="pointer-events-none absolute -top-48 -right-40 w-[560px] h-[560px] rounded-full bg-[#D91E3A]/25 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 -left-48 w-[460px] h-[460px] rounded-full bg-[#D91E3A]/10 blur-3xl" />
      <div className="relative max-w-6xl mx-auto px-5 py-8 lg:py-14">
        <header className="flex items-center gap-3 mb-10">
          <Image src="/brand/logo-mark.png" alt="" width={40} height={40} />
          <div><p className="font-semibold tracking-tight">Forte Company</p><p className="text-[11px] text-white/50 uppercase tracking-[0.2em]">Marketing e Vendas</p></div>
        </header>

        <div className="grid lg:grid-cols-[1fr_1.15fr] gap-10 lg:gap-14 items-start">
          <section className="min-w-0">
            <div className="flex items-center gap-4">
              <div className="relative w-24 h-24 rounded-full p-[3px] bg-gradient-to-br from-[#D91E3A] to-[#5a0c18] shrink-0">
                {FOTO_DANIEL
                  ? <Image src={FOTO_DANIEL} alt="Daniel Nobre" width={96} height={96} className="w-full h-full rounded-full object-cover" />
                  : <div className="w-full h-full rounded-full bg-[#141418] flex items-center justify-center text-2xl font-semibold" data-testid="foto-placeholder">DN</div>}
              </div>
              <div><p className="text-lg font-semibold">Daniel Nobre</p><p className="text-sm text-white/60">Fundador da Forte Company</p></div>
            </div>
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.25em] text-[#E74E6B]">Conversa estratégica gratuita</p>
            <h1 className="mt-3 text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight tracking-tight">Agende uma conversa com a <span className="text-[#D91E3A]">Forte Company</span></h1>
            <p className="mt-5 text-white/70 leading-relaxed max-w-lg">Em {AGENDA_CONFIG.durationMin} minutos, vamos entender o momento da sua empresa, onde estão os gargalos de leads e vendas e quais caminhos fazem sentido para crescer com tráfego pago, conteúdo e processo comercial.</p>
            <ul className="mt-7 space-y-3 text-sm text-white/80">
              <li className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center"><Clock size={16} className="text-[#E74E6B]" /></span>{AGENDA_CONFIG.durationMin} minutos, sem compromisso</li>
              <li className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center"><Video size={16} className="text-[#E74E6B]" /></span>Online, por videochamada</li>
              <li className="flex items-center gap-3"><span className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center"><CalendarCheck size={16} className="text-[#E74E6B]" /></span>Horários de Brasília (Natal/RN)</li>
            </ul>
          </section>

          <section className="min-w-0 rounded-3xl bg-[#111114]/90 border border-white/10 shadow-2xl shadow-black/50 p-5 sm:p-7 backdrop-blur">
            {failed
              ? <p className="text-white/70 text-sm py-10 text-center">A agenda está indisponível no momento. Tente novamente em alguns minutos.</p>
              : <Booking days={days} origem={origem} />}
          </section>
        </div>
        <p className="mt-14 text-center text-xs text-white/30">© Forte Company · Natal/RN · <a href="/privacidade" className="underline hover:text-white/60">Política de privacidade</a></p>
      </div>
    </div>
  );
}

import Image from "next/image";
import { ContactForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fale com a Forte Company", description: "Deixe seus dados e a equipe da Forte Company entra em contato." };

/** Página pública de captação. Use ?origem=Instagram&campanha=Black%20Friday para marcar de onde o lead veio. */
export default async function ContactPage({ searchParams }: { searchParams: Promise<{ origem?: string; campanha?: string; utm_source?: string; utm_campaign?: string }> }) {
  const sp = await searchParams;
  const source = (sp.origem ?? sp.utm_source ?? "").trim().slice(0, 60) || null;
  const campaign = (sp.campanha ?? sp.utm_campaign ?? "").trim().slice(0, 160) || null;
  return (
    <div className="min-h-screen bg-[#0a0a0c] text-white relative overflow-hidden flex items-center justify-center p-4">
      <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-brand/25 blur-3xl" />
      <div className="absolute bottom-0 -left-40 w-[420px] h-[420px] rounded-full bg-brand/10 blur-3xl" />
      <div className="relative w-full max-w-lg">
        <div className="flex items-center gap-3 mb-6"><Image src="/brand/logo-mark.png" alt="" width={44} height={44} /><div><p className="font-semibold text-lg tracking-tight">Forte Company</p><p className="text-xs text-white/50 uppercase tracking-widest">Marketing e Vendas</p></div></div>
        <div className="bg-surface text-fg rounded-2xl p-6 shadow-2xl">
          <h1 className="text-xl font-semibold">Vamos fazer sua empresa vender mais?</h1>
          <p className="text-sm text-muted mt-1 mb-4">Deixe seus dados e nossa equipe entra em contato para entender o seu negócio.</p>
          <ContactForm source={source} campaign={campaign} />
        </div>
      </div>
    </div>
  );
}

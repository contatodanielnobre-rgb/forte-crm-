import Image from "next/image";
import { ContactForm } from "./form";

export const dynamic = "force-dynamic";

const TRACKING = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id", "fbclid", "gclid", "gbraid", "wbraid", "ttclid", "li_fat_id", "campaign_id", "adset_id", "ad_id"];
export const metadata = { title: "Fale com a Forte Company", description: "Deixe seus dados e a equipe da Forte Company entra em contato." };

/** Página pública de captação. Use ?origem=Instagram&campanha=Black%20Friday para marcar de onde o lead veio. */
export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const sp: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) { const s = (Array.isArray(v) ? v[0] : v)?.trim(); if (s) sp[k] = s; }
  const source = (sp.origem ?? sp.utm_source ?? "").slice(0, 60) || null;
  const campaign = (sp.campanha ?? sp.utm_campaign ?? "").slice(0, 160) || null;
  // UTMs e IDs de clique dos anúncios: ligam o lead à campanha no painel de Tráfego Pago
  const tracking = Object.fromEntries(TRACKING.filter((k) => sp[k]).map((k) => [k, sp[k].slice(0, 200)]));
  return (
    <div className="min-h-screen bg-[#0a0a0c] text-white relative overflow-hidden flex items-center justify-center p-4">
      <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-brand/25 blur-3xl" />
      <div className="absolute bottom-0 -left-40 w-[420px] h-[420px] rounded-full bg-brand/10 blur-3xl" />
      <div className="relative w-full max-w-lg">
        <div className="flex items-center gap-3 mb-6"><Image src="/brand/logo-mark.png" alt="" width={44} height={44} /><div><p className="font-semibold text-lg tracking-tight">Forte Company</p><p className="text-xs text-white/50 uppercase tracking-widest">Marketing e Vendas</p></div></div>
        <div className="bg-surface text-fg rounded-2xl p-6 shadow-2xl">
          <h1 className="text-xl font-semibold">Vamos fazer sua empresa vender mais?</h1>
          <p className="text-sm text-muted mt-1 mb-4">Deixe seus dados e nossa equipe entra em contato para entender o seu negócio.</p>
          <ContactForm source={source} campaign={campaign} tracking={tracking} />
        </div>
      </div>
    </div>
  );
}

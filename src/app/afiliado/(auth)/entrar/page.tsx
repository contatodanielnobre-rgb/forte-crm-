import { redirect } from "next/navigation";
import { getAffiliate } from "@/lib/affiliates/session";
import { getAffiliateSettings } from "@/lib/affiliates/settings";
import { LoginForm } from "../forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar · Afiliados" };
export default async function AffiliateLoginPage() {
  if (await getAffiliate()) redirect("/afiliado");
  const s = await getAffiliateSettings();
  return (<><h2 className="text-xl font-semibold">Área do afiliado</h2><p className="text-sm text-muted mb-6">Entre para ver suas indicações, comissões e saques.</p><LoginForm allowSignup={s.selfSignup} /></>);
}

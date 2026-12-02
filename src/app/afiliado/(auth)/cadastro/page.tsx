import { redirect } from "next/navigation";
import { getAffiliateSettings } from "@/lib/affiliates/settings";
import { SignupForm } from "../forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cadastro · Afiliados" };
export default async function AffiliateSignupPage() {
  const s = await getAffiliateSettings();
  if (!s.selfSignup) redirect("/afiliado/entrar");
  return (<><h2 className="text-xl font-semibold">Quero ser afiliado</h2><p className="text-sm text-muted mb-6">Preencha seus dados. A equipe da Forte analisa e libera seu acesso.</p><SignupForm /></>);
}

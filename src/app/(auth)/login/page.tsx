import { redirect } from "next/navigation";
import { hasUsers } from "@/lib/bootstrap";
import { getSession } from "@/lib/auth";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar" };
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!(await hasUsers())) redirect("/setup");
  if (await getSession()) redirect("/dashboard");
  const { next } = await searchParams;
  return (
    <AuthShell
      eyebrow="FORTE CRM · Centro de comando"
      title={<>Vendas, clientes e operação <span className="bg-gradient-to-r from-[#ff3b5c] to-[#D91E3A] bg-clip-text text-transparent">em um só comando.</span></>}
      subtitle="Leads, pipeline, FORTE CHAT, financeiro, jornada do cliente e desempenho da equipe — integrados e em tempo real."
      footer="Conexão criptografada · Forte Company · Marketing e Vendas"
    >
      <div className="mb-7">
        <h2 className="text-xl font-semibold tracking-tight">Bem-vindo de volta</h2>
        <p className="text-sm text-white/50 mt-1">Entre com suas credenciais para acessar o FORTE CRM.</p>
      </div>
      <LoginForm next={next} />
    </AuthShell>
  );
}

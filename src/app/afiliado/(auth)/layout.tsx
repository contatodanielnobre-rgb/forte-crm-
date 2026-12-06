import { AuthShell } from "@/components/auth-shell";

export default function AffiliateAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthShell
      eyebrow="FORTE PARCEIROS · Programa de afiliados"
      title={<>Indique a Forte Company e <span className="bg-gradient-to-r from-[#ff3b5c] to-[#D91E3A] bg-clip-text text-transparent">ganhe a cada contrato.</span></>}
      subtitle="Compartilhe seu link, acompanhe suas indicações e peça o saque das suas comissões em um só lugar."
      footer="Conexão criptografada · FORTE PARCEIROS"
    >
      <div className="[&_.text-muted]:text-white/50">{children}</div>
    </AuthShell>
  );
}

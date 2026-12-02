import Image from "next/image";

export default function AffiliateAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between p-12 bg-[#0a0a0c] text-white relative overflow-hidden">
        <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-brand/25 blur-3xl" />
        <div className="absolute bottom-0 -left-40 w-[420px] h-[420px] rounded-full bg-brand/10 blur-3xl" />
        <Image src="/brand/logo-mark.png" alt="Forte Company" width={64} height={64} className="relative" />
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold tracking-tight leading-tight">Indique a Forte Company e ganhe a cada pagamento.</h1>
          <p className="mt-4 text-white/60">Compartilhe seu link, acompanhe suas indicações e peça o saque das suas comissões em um só lugar.</p>
        </div>
        <p className="relative text-xs text-white/40">FORTE PARCEIROS · Programa de afiliados</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm animate-fadeUp">
          <Image src="/brand/logo-full.png" alt="Forte Company" width={200} height={70} className="mb-8" priority />
          {children}
        </div>
      </div>
    </div>
  );
}

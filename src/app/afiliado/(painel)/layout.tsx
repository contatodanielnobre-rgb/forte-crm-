import Image from "next/image";
import { LogOut } from "lucide-react";
import { ToastProvider } from "@/components/toast";
import { requireAffiliate } from "@/lib/affiliates/session";
import { affiliateLogout } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Painel do afiliado" };

export default async function AffiliateLayout({ children }: { children: React.ReactNode }) {
  const a = await requireAffiliate();
  return (
    <ToastProvider>
      <header className="h-16 bg-[#0a0a0c] text-white border-b border-white/5 sticky top-0 z-30">
        <div className="max-w-[1500px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Image src="/brand/logo-mark.png" alt="" width={32} height={32} />
            <div className="leading-tight"><p className="font-semibold tracking-tight">FORTE <span className="text-brand">PARCEIROS</span></p><p className="text-[10px] text-white/40 uppercase tracking-widest">Programa de afiliados</p></div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:block text-sm text-white/70">{a.name}</span>
            <form action={affiliateLogout}><button className="btn btn-sm text-white/70 hover:text-white hover:bg-white/10"><LogOut size={14} /> Sair</button></form>
          </div>
        </div>
      </header>
      <main className="max-w-[1500px] mx-auto p-4 sm:p-6">{children}</main>
    </ToastProvider>
  );
}

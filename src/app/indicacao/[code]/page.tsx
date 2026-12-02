import Image from "next/image";
import { eq, sql } from "drizzle-orm";
import { Gift } from "lucide-react";
import { db, t } from "@/db";
import { num } from "@/lib/format";
import { ReferralForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Indicação · Forte Company" };

export default async function ReferralPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [row] = await db.select({ link: t.affiliateLinks, affName: t.affiliates.name, affStatus: t.affiliates.status })
    .from(t.affiliateLinks).innerJoin(t.affiliates, eq(t.affiliates.id, t.affiliateLinks.affiliateId)).where(eq(t.affiliateLinks.code, code));
  const valid = !!row && row.link.active && row.affStatus === "ATIVO";
  if (valid) await db.update(t.affiliateLinks).set({ clicks: sql`${t.affiliateLinks.clicks} + 1` }).where(eq(t.affiliateLinks.id, row.link.id));
  const discount = valid ? num(row.link.discountPercent) : 0;
  return (
    <div className="min-h-screen bg-[#0a0a0c] text-white relative overflow-hidden flex items-center justify-center p-4">
      <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-brand/25 blur-3xl" />
      <div className="absolute bottom-0 -left-40 w-[420px] h-[420px] rounded-full bg-brand/10 blur-3xl" />
      <div className="relative w-full max-w-lg">
        <div className="flex items-center gap-3 mb-6"><Image src="/brand/logo-mark.png" alt="" width={44} height={44} /><div><p className="font-semibold text-lg tracking-tight">Forte Company</p><p className="text-xs text-white/50 uppercase tracking-widest">Marketing e Vendas</p></div></div>
        <div className="bg-surface text-fg rounded-2xl p-6 shadow-2xl">
          {!valid ? (
            <div className="text-center py-8"><p className="text-lg font-semibold">Link indisponível</p><p className="text-sm text-muted mt-1">Este link de indicação não está mais ativo. Peça um novo link para quem te indicou.</p></div>
          ) : (<>
            <h1 className="text-xl font-semibold">{row.affName.split(" ")[0]} indicou você para a Forte Company</h1>
            <p className="text-sm text-muted mt-1 mb-4">Deixe seus dados e nossa equipe entra em contato para entender o seu negócio.</p>
            {discount > 0 && <div className="mb-4 rounded-xl bg-brand/10 border border-brand/20 px-4 py-3 flex items-center gap-3"><Gift className="text-brand shrink-0" size={22} /><p className="text-sm">Por vir com esta indicação, você tem <b>{discount}% de desconto</b> ao fechar com a Forte.</p></div>}
            <ReferralForm code={code} />
          </>)}
        </div>
      </div>
    </div>
  );
}

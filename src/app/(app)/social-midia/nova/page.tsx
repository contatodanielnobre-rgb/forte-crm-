import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { NewCampaignForm } from "./form";

export const metadata = { title: "Nova campanha · Social Mídia" };
export const dynamic = "force-dynamic";

export default async function NewSocialPage({ searchParams }: { searchParams: Promise<{ cliente?: string; nome?: string }> }) {
  const user = await requirePage("approvals.manage");
  const { cliente, nome } = await searchParams;
  const [clients, users] = await Promise.all([
    db.select({ id: t.clients.id, name: t.clients.name, company: t.clients.company }).from(t.clients).orderBy(asc(t.clients.name)),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(eq(t.users.active, true)).orderBy(asc(t.users.name)),
  ]);
  return (
    <div data-testid="social-new-page">
      <Link href="/social-midia" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} />Cliente Social Mídia</Link>
      <PageHeader title="Nova campanha" subtitle="Preencha o roteiro das semanas 1 a 4 e diga se cada uma é reels, carrossel ou post. As artes da entrega podem ser enviadas agora ou depois." />
      <NewCampaignForm clients={clients.map((c) => ({ id: c.id, name: c.company ? `${c.company} (${c.name})` : c.name }))} users={users}
        initial={{ clientId: clients.some((c) => c.id === cliente) ? cliente! : null, clientName: clients.some((c) => c.id === cliente) ? "" : (nome ?? "").slice(0, 160), name: "", responsibleId: user.id }} />
    </div>
  );
}

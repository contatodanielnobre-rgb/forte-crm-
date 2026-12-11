import Link from "next/link";
import { asc } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { studioCarousels } from "@/lib/approvals/studio";
import { Builder } from "./builder";
import { paperStatus } from "@/lib/paper/client";

export const metadata = { title: "Nova aprovação" };
export const dynamic = "force-dynamic";

export default async function NewApprovalPage({ searchParams }: { searchParams: Promise<{ geracao?: string; cliente?: string }> }) {
  const user = await requirePage("approvals.manage");
  const { geracao, cliente } = await searchParams;
  const [clients, carousels, paper] = await Promise.all([
    db.select({ id: t.clients.id, name: t.clients.name, company: t.clients.company, whatsapp: t.clients.whatsapp, phone: t.clients.phone }).from(t.clients).orderBy(asc(t.clients.name)),
    studioCarousels(geracao),
    paperStatus().catch(() => ({ connected: false })),
  ]);
  return (
    <div data-testid="approval-builder">
      <Link href="/aprovacoes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} />Aprovações</Link>
      <PageHeader title="Nova aprovação" subtitle="Escolha as artes ou vídeos, diga para quem é e gere o link do cliente." />
      <Builder clients={clients.map((c) => ({ id: c.id, name: c.company || c.name, contact: c.name, phone: c.whatsapp || c.phone || "" }))} carousels={carousels} preselect={geracao ?? null} client={cliente ?? null} canCreator={can(user.role, "creator.use")} paper={{ connected: paper.connected, canSettings: can(user.role, "settings.manage") }} />
    </div>
  );
}

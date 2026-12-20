import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { itemsOf } from "@/lib/social/core";
import { publicBase } from "@/lib/approvals/shared";
import { signedUrls } from "@/lib/approvals/storage";
import { clientKey, clientPath, stageState, type Decision, type Media, type Stage } from "@/lib/social/shared";
import { AutoRefresh } from "../../aprovacoes/auto-refresh";
import { Board } from "./board";

export const metadata = { title: "Campanha · Social Mídia" };
export const dynamic = "force-dynamic";

export default async function SocialDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  await requirePage("approvals.manage");
  const [{ id }, { novo }] = await Promise.all([params, searchParams]);
  const [c] = await db.select().from(t.socialCampaigns).where(eq(t.socialCampaigns.id, id));
  if (!c) notFound();
  const [items, clients, users] = await Promise.all([
    itemsOf(c.id),
    db.select({ id: t.clients.id, name: t.clients.name, company: t.clients.company }).from(t.clients).orderBy(asc(t.clients.name)),
    db.select({ id: t.users.id, name: t.users.name, active: t.users.active }).from(t.users).orderBy(asc(t.users.name)),
  ]);
  const paths = items.flatMap((i) => ((i.media ?? []) as Media[]).map((m) => m.path));
  const thumbs = Object.fromEntries(await signedUrls(paths, 3 * 3600).catch(() => new Map<string, string>()));
  const script = stageState(items, "ROTEIRO", c.scriptSentAt), delivery = stageState(items, "ENTREGA", c.deliverySentAt);
  return (
    <div>
      <Link href={clientPath(clientKey(c))} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} />{c.clientName} · todas as campanhas</Link>
      <AutoRefresh active={script === "AGUARDANDO" || delivery === "AGUARDANDO"} seconds={15} />
      <Board fresh={novo === "1"} base={publicBase()} thumbs={thumbs}
        campaign={{ id: c.id, token: c.token, clientId: c.clientId, clientName: c.clientName, name: c.name, responsibleId: c.responsibleId, notice: c.notice ?? null,
          reviewer: c.reviewerName && c.reviewedAt ? `${c.reviewerName}${c.reviewerContact ? ` (${c.reviewerContact})` : ""}` : null, reviewedAt: c.reviewedAt?.toISOString() ?? null,
          responsible: users.find((u) => u.id === c.responsibleId)?.name ?? null, viewedAt: c.viewedAt?.toISOString() ?? null,
          scriptSentAt: c.scriptSentAt?.toISOString() ?? null, deliverySentAt: c.deliverySentAt?.toISOString() ?? null, createdAt: c.createdAt.toISOString(), script, delivery }}
        items={items.map((i) => ({ id: i.id, stage: i.stage as Stage, week: i.week, content: i.content, driveUrl: i.driveUrl, title: i.title ?? null, kind: i.kind ?? "POST", caption: i.caption ?? null, media: (i.media ?? []) as Media[], decision: i.decision as Decision, comment: i.comment, previousComment: i.previousComment, decidedAt: i.decidedAt?.toISOString() ?? null }))}
        clients={clients.map((x) => ({ id: x.id, name: x.company ? `${x.company} (${x.name})` : x.name }))}
        users={users.filter((u) => u.active || u.id === c.responsibleId).map((u) => ({ id: u.id, name: u.name }))} />
    </div>
  );
}

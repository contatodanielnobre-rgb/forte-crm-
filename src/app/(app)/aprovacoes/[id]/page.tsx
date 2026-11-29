import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { slidesOf } from "@/lib/approvals/core";
import { approvalPath, publicBase, slideLabel, type ApprovalStatus, type Decision } from "@/lib/approvals/shared";
import { agentState } from "@/lib/approvals/agent";
import { signedUrls } from "@/lib/approvals/storage";
import { newerVersions } from "@/lib/approvals/studio";
import { AutoRefresh } from "../auto-refresh";
import { Detail } from "./detail";

export const metadata = { title: "Aprovação" };
export const dynamic = "force-dynamic";

export default async function ApprovalDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  await requirePage("approvals.manage");
  const [{ id }, { novo }] = await Promise.all([params, searchParams]);
  const [a] = await db.select().from(t.approvals).where(eq(t.approvals.id, id));
  if (!a) notFound();
  const slides = await slidesOf(a.id);
  const [versions, { state }] = await Promise.all([
    db.select().from(t.approvalSlideVersions).where(eq(t.approvalSlideVersions.approvalId, a.id)).orderBy(desc(t.approvalSlideVersions.archivedAt)),
    agentState(a),
  ]);
  const [urls, newer, creator] = await Promise.all([
    signedUrls([...slides.map((s) => s.path), ...versions.map((v) => v.path)], 3600).catch(() => new Map<string, string>()),
    newerVersions(slides.flatMap((s) => (s.sourceImageId ? [s.sourceImageId] : []))),
    a.createdBy ? db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, a.createdBy)) : Promise.resolve([]),
  ]);
  const many = new Set(slides.map((s) => s.carousel)).size > 1;
  // cada versão guardada, com o que entrou no lugar dela (a versão seguinte ou a arte atual)
  const archived = versions.flatMap((v, i) => {
    const s = slides.find((x) => x.id === v.slideId);
    if (!s) return [];
    const next = versions.slice(0, i).reverse().find((x) => x.slideId === v.slideId);
    return [{ id: v.id, label: slideLabel(s, many), kind: v.kind, request: v.request, by: v.by, version: v.round, at: v.archivedAt.toISOString(), before: urls.get(v.path) ?? "", after: urls.get(next?.path ?? s.path) ?? "" }];
  });
  return (
    <div>
      <Link href="/aprovacoes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} />Aprovações</Link>
      <AutoRefresh active={a.status === "AGUARDANDO"} seconds={10} />
      <Detail fresh={novo === "1"} base={publicBase()} agent={state} archived={archived}
        approval={{ id: a.id, title: a.title, clientName: a.clientName, clientPhone: a.clientPhone, message: a.message, status: a.status as ApprovalStatus, round: a.round, path: approvalPath(a), createdBy: creator[0]?.name ?? null,
          createdAt: a.createdAt.toISOString(), viewedAt: a.viewedAt?.toISOString() ?? null, respondedAt: a.respondedAt?.toISOString() ?? null, expiresAt: a.expiresAt.toISOString(), expired: a.status === "AGUARDANDO" && a.expiresAt.getTime() < Date.now() }}
        slides={slides.map((s) => ({ id: s.id, carousel: s.carousel, carouselTitle: s.carouselTitle, caption: s.carouselCaption, position: s.position, kind: s.kind, width: s.width, height: s.height, decision: s.decision as Decision, comment: s.comment, previousComment: s.previousComment,
          url: urls.get(s.path) ?? "", download: `/api/aprovar/${a.token}/imagem/${s.id}?baixar=1`, newer: s.sourceImageId ? newer.get(s.sourceImageId) ?? null : null }))} />
    </div>
  );
}

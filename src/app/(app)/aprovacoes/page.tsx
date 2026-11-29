import Link from "next/link";
import { asc, desc, inArray } from "drizzle-orm";
import { Check, CheckCheck, Clock3, Eye, PencilLine, Plus, Send } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Badge, Empty, Kpi } from "@/components/ui";
import { fmtRelative } from "@/lib/format";
import { publicBase, STATUS_LABEL, STATUS_TONE, type ApprovalStatus } from "@/lib/approvals/shared";
import { signedUrls } from "@/lib/approvals/storage";
import { cn } from "@/lib/utils";
import { AutoRefresh } from "./auto-refresh";
import { CopyLink } from "./copy-link";

export const metadata = { title: "Aprovações" };
export const dynamic = "force-dynamic";

const FILTERS: [string, string][] = [["", "Todas"], ["AGUARDANDO", "Aguardando"], ["AJUSTES", "Com ajustes"], ["APROVADO", "Aprovadas"], ["ENCERRADO", "Encerradas"]];

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePage("approvals.manage");
  const { status = "" } = await searchParams;
  const all = await db.select().from(t.approvals).orderBy(desc(t.approvals.createdAt)).limit(200);
  const list = status ? all.filter((a) => a.status === status) : all;
  const slides = list.length ? await db.select().from(t.approvalSlides).where(inArray(t.approvalSlides.approvalId, list.map((a) => a.id))).orderBy(asc(t.approvalSlides.carousel), asc(t.approvalSlides.position)) : [];
  const covers = slides.filter((s) => s.carousel === 1 && s.position <= 3);
  const urls = await signedUrls(covers.map((s) => s.path), 3600).catch(() => new Map<string, string>());
  const count = (s: ApprovalStatus) => all.filter((a) => a.status === s).length;

  return (
    <div data-testid="approvals-list">
      <PageHeader title="Aprovações" subtitle="Envie carrosséis por link, o cliente aprova ou pede ajuste, e a resposta chega aqui."
        actions={<Link href="/aprovacoes/nova" className="btn-primary btn-sm" data-testid="approval-new"><Plus size={14} />Nova aprovação</Link>} />
      <AutoRefresh active={count("AGUARDANDO") > 0} seconds={25} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Aguardando o cliente" value={count("AGUARDANDO")} icon={Clock3} tone="amber" />
        <Kpi label="Com ajustes pedidos" value={count("AJUSTES")} icon={PencilLine} tone="brand" />
        <Kpi label="Aprovadas" value={count("APROVADO")} icon={CheckCheck} tone="green" />
        <Kpi label="Slides enviados (nesta lista)" value={slides.length} icon={Send} tone="blue" />
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-line mb-4">
        {FILTERS.map(([k, label]) => <Link key={k} href={k ? `/aprovacoes?status=${k}` : "/aprovacoes"} className={cn("px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition", status === k ? "border-brand font-medium" : "border-transparent text-muted hover:text-fg")}>{label}</Link>)}
      </nav>
      {!list.length ? (
        <div className="card"><Empty icon={CheckCheck} title={status ? "Nada neste filtro" : "Nenhum envio ainda"} hint="Escolha os slides no Criador de Conteúdo ou envie do computador, gere o link e mande para o cliente."
          action={<Link href="/aprovacoes/nova" className="btn-primary btn-sm"><Plus size={14} />Nova aprovação</Link>} /></div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const mine = slides.filter((s) => s.approvalId === a.id);
            const ok = mine.filter((s) => s.decision === "APROVADO").length, change = mine.filter((s) => s.decision === "AJUSTE").length;
            const cars = new Set(mine.map((s) => s.carousel)).size;
            const state = a.status as ApprovalStatus;
            const thumbs = covers.filter((s) => s.approvalId === a.id);
            const expired = state === "AGUARDANDO" && a.expiresAt.getTime() < Date.now();
            return (
              <li key={a.id} className="card overflow-hidden animate-fadeUp flex flex-col" data-testid="approval-card" data-status={a.status}>
                <Link href={`/aprovacoes/${a.id}`} className="group relative flex h-44 items-center justify-center overflow-hidden bg-[radial-gradient(120%_120%_at_100%_0%,rgba(217,30,58,.28),transparent_55%)] bg-surface-2">
                  {thumbs.map((s, i) => {
                    const k = i - (thumbs.length - 1) / 2;
                    // eslint-disable-next-line @next/next/no-img-element
                    return <img key={s.id} src={urls.get(s.path)} alt="" loading="lazy" className="absolute h-36 rounded-xl object-cover shadow-lg ring-1 ring-black/10 transition-transform duration-500 group-hover:scale-105" style={{ aspectRatio: s.width && s.height ? s.width / s.height : 0.8, transform: `translateX(${k * 62}px) rotate(${k * 7}deg) translateY(${Math.abs(k) * 8}px)`, zIndex: 5 - Math.abs(Math.round(k * 2)) }} />;
                  })}
                  <span className="absolute left-3 top-3 z-10"><Badge tone={expired ? "gray" : STATUS_TONE[state]} className="!bg-surface">{expired ? "Prazo vencido" : STATUS_LABEL[state]}</Badge></span>
                </Link>
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <Link href={`/aprovacoes/${a.id}`} className="block"><p className="font-semibold truncate hover:text-brand">{a.title}</p><p className="text-xs text-muted truncate">{a.clientName} · {cars} {cars === 1 ? "carrossel" : "carrosséis"} · {mine.length} slides</p></Link>
                  <div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-surface-2"><span className="bg-emerald-500" style={{ width: `${(ok / Math.max(1, mine.length)) * 100}%` }} /><span className="bg-brand" style={{ width: `${(change / Math.max(1, mine.length)) * 100}%` }} /></div>
                    <p className="mt-1.5 flex items-center gap-3 text-[11px] text-muted"><span className="inline-flex items-center gap-1"><Check size={12} className="text-emerald-500" />{ok} {ok === 1 ? "aprovado" : "aprovados"}</span><span className="inline-flex items-center gap-1"><PencilLine size={11} className="text-brand" />{change} {change === 1 ? "ajuste" : "ajustes"}</span><span className="ml-auto inline-flex items-center gap-1">{a.viewedAt && !a.respondedAt && <><Eye size={12} />aberto · </>}{fmtRelative(a.respondedAt ?? a.createdAt)}</span></p>
                  </div>
                  <div className="mt-auto flex gap-2">
                    <Link href={`/aprovacoes/${a.id}`} className="btn-secondary btn-sm flex-1">Abrir</Link>
                    {state !== "ENCERRADO" && <CopyLink path={`/aprovar/${a.slug}/${a.token}`} base={publicBase()} />}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

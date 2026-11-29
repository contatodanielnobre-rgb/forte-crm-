import Link from "next/link";
import { Suspense } from "react";
import { asc, inArray } from "drizzle-orm";
import { Check, CheckCheck, Clock3, Eye, Film, Image as ImageIcon, PencilLine, Plus } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Badge, Empty, Kpi } from "@/components/ui";
import { fmtDate, fmtRelative } from "@/lib/format";
import { approvalPath, MATERIAL_LABEL, publicBase, STATUS_LABEL, STATUS_TONE, type ApprovalStatus } from "@/lib/approvals/shared";
import { approvalClients, listApprovals, periodRange, type ApprovalFilters } from "@/lib/approvals/list";
import { Media } from "@/components/approval-media";
import { signedUrls } from "@/lib/approvals/storage";
import { cn } from "@/lib/utils";
import { AutoRefresh } from "./auto-refresh";
import { AutoSwitch } from "./auto-switch";
import { autoMode } from "@/lib/approvals/agent";
import { CopyLink } from "./copy-link";
import { Filters } from "./filters";

export const metadata = { title: "Aprovações" };
export const dynamic = "force-dynamic";

const FILTERS: [string, string][] = [["", "Todas"], ["AGUARDANDO", "Aguardando"], ["AJUSTES", "Com ajustes"], ["APROVADO", "Aprovadas"], ["ENCERRADO", "Encerradas"]];

type Search = ApprovalFilters & { status?: string; ver?: string };
const str = (v: unknown) => (typeof v === "string" ? v : "");

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePage("approvals.manage");
  const sp = await searchParams;
  const status = str(sp.status), list_view = str(sp.ver) === "lista";
  const f: ApprovalFilters = { cliente: str(sp.cliente), tipo: str(sp.tipo), periodo: str(sp.periodo), de: str(sp.de), ate: str(sp.ate) };
  const [all, clients, auto] = await Promise.all([listApprovals(f), approvalClients(), autoMode()]);
  const list = status ? all.filter((a) => a.status === status) : all;
  // as abas de status mantêm os outros filtros
  const keep = new URLSearchParams(Object.entries({ ...f, ver: str(sp.ver) }).filter(([, v]) => v) as [string, string][]);
  const tabHref = (k: string) => { const q = new URLSearchParams(keep); if (k) q.set("status", k); return `/aprovacoes${q.size ? `?${q}` : ""}`; };
  const filtered = [...keep.keys()].some((k) => k !== "ver");
  const range = periodRange(f);
  const clientLabel = clients.find((c) => c.value === f.cliente)?.label;
  const slides = list.length ? await db.select().from(t.approvalSlides).where(inArray(t.approvalSlides.approvalId, list.map((a) => a.id))).orderBy(asc(t.approvalSlides.carousel), asc(t.approvalSlides.position)) : [];
  // capa do cartão: o primeiro item de cada post (assim o vídeo aparece), completando com o carrossel 1, até 3
  const covers = list.flatMap((a) => {
    const mine = slides.filter((s) => s.approvalId === a.id);
    const firsts = mine.filter((s) => s.position === 1);
    return [...firsts, ...mine.filter((s) => s.carousel === 1 && s.position > 1)].slice(0, 3);
  });
  const urls = await signedUrls(covers.map((s) => s.path), 3600).catch(() => new Map<string, string>());
  const count = (s: ApprovalStatus) => all.filter((a) => a.status === s).length;

  return (
    <div data-testid="approvals-list">
      <PageHeader title="Aprovações" subtitle="Envie artes e vídeos por link, o cliente aprova ou pede ajuste, e a resposta chega aqui."
        actions={<Link href="/aprovacoes/nova" className="btn-primary btn-sm" data-testid="approval-new"><Plus size={14} />Nova aprovação</Link>} />
      <AutoRefresh active={count("AGUARDANDO") > 0} seconds={25} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Aguardando o cliente" value={count("AGUARDANDO")} icon={Clock3} tone="amber" />
        <Kpi label="Com ajustes pedidos" value={count("AJUSTES")} icon={PencilLine} tone="brand" />
        <Kpi label="Aprovadas" value={count("APROVADO")} icon={CheckCheck} tone="green" />
        <Kpi label={filtered ? "Envios neste filtro" : "Envios no total"} value={all.length} icon={Film} tone="blue" />
      </div>
      <AutoSwitch on={auto} />
      <Suspense><Filters clients={clients} /></Suspense>
      {filtered && <p className="mb-3 text-sm text-muted" data-testid="filter-summary">Mostrando {list.length} {list.length === 1 ? "envio" : "envios"}{clientLabel ? <> de <b className="text-fg">{clientLabel}</b></> : ""}{f.tipo === "video" ? " com vídeo" : f.tipo === "artes" ? " com artes" : ""}{range.from || range.to ? <> · {range.from && range.to ? `de ${fmtDate(range.from + "T12:00:00")} a ${fmtDate(range.to + "T12:00:00")}` : range.from ? `a partir de ${fmtDate(range.from + "T12:00:00")}` : `até ${fmtDate(range.to + "T12:00:00")}`}</> : ""}</p>}
      <nav className="flex gap-1 overflow-x-auto border-b border-line mb-4">
        {FILTERS.map(([k, label]) => <Link key={k} href={tabHref(k)} className={cn("px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition", status === k ? "border-brand font-medium" : "border-transparent text-muted hover:text-fg")}>{label}</Link>)}
      </nav>
      {!list.length ? (
        <div className="card"><Empty icon={CheckCheck} title={status || filtered ? "Nada neste filtro" : "Nenhum envio ainda"} hint={filtered ? "Mude o cliente, o material ou o período para ver outros envios." : "Escolha artes no Criador de Conteúdo ou envie artes e vídeos do computador, gere o link e mande para o cliente."}
          action={<Link href="/aprovacoes/nova" className="btn-primary btn-sm"><Plus size={14} />Nova aprovação</Link>} /></div>
      ) : list_view ? (
        <div className="card overflow-x-auto" data-testid="approvals-table">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted"><th className="px-4 py-3 font-medium">Cliente</th><th className="px-4 py-3 font-medium">Material para aprovação</th><th className="px-4 py-3 font-medium">Data</th><th className="px-4 py-3 font-medium">Situação</th><th className="px-4 py-3" /></tr></thead>
            <tbody>
              {list.map((a) => {
                const state = a.status as ApprovalStatus, expired = state === "AGUARDANDO" && a.expiresAt.getTime() < Date.now();
                const mine = slides.filter((s) => s.approvalId === a.id), ok = mine.filter((s) => s.decision === "APROVADO").length;
                return (
                  <tr key={a.id} className="border-b border-line last:border-0 hover:bg-surface-2/60" data-testid="approval-row" data-material={a.material}>
                    <td className="px-4 py-3 font-medium">{a.clientName}</td>
                    <td className="px-4 py-3"><Link href={`/aprovacoes/${a.id}`} className="hover:text-brand"><span className="font-medium">{a.title}</span></Link>
                      <p className="mt-0.5 flex items-center gap-2 text-xs text-muted"><Badge tone={a.material === "VIDEO" ? "blue" : a.material === "MISTO" ? "amber" : "gray"}>{MATERIAL_LABEL[a.material]}</Badge>{a.arts > 0 && <span className="inline-flex items-center gap-1"><ImageIcon size={12} />{a.arts} {a.arts === 1 ? "arte" : "artes"}</span>}{a.videos > 0 && <span className="inline-flex items-center gap-1"><Film size={12} />{a.videos} {a.videos === 1 ? "vídeo" : "vídeos"}</span>}</p></td>
                    <td className="whitespace-nowrap px-4 py-3"><p>{fmtDate(a.createdAt)}</p><p className="text-xs text-muted">{a.respondedAt ? `respondido ${fmtRelative(a.respondedAt)}` : `vale até ${fmtDate(a.expiresAt)}`}</p></td>
                    <td className="whitespace-nowrap px-4 py-3"><Badge tone={expired ? "gray" : STATUS_TONE[state]}>{expired ? "Prazo vencido" : STATUS_LABEL[state]}</Badge><p className="mt-1 text-xs text-muted">{ok} de {mine.length} aprovados</p></td>
                    <td className="px-4 py-3 text-right"><Link href={`/aprovacoes/${a.id}`} className="btn-secondary btn-sm">Abrir</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
                    return <Media key={s.id} kind={s.kind} src={urls.get(s.path) ?? ""} loading="lazy" className="absolute h-36 rounded-xl object-cover shadow-lg ring-1 ring-black/10 transition-transform duration-500 group-hover:scale-105" style={{ aspectRatio: s.width && s.height ? s.width / s.height : 0.8, transform: `translateX(${k * 62}px) rotate(${k * 7}deg) translateY(${Math.abs(k) * 8}px)`, zIndex: 5 - Math.abs(Math.round(k * 2)) }} />;
                  })}
                  <span className="absolute left-3 top-3 z-10"><Badge tone={expired ? "gray" : STATUS_TONE[state]} className="!bg-surface">{expired ? "Prazo vencido" : STATUS_LABEL[state]}</Badge></span>
                </Link>
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <Link href={`/aprovacoes/${a.id}`} className="block"><p className="font-semibold truncate hover:text-brand">{a.title}</p><p className="text-xs text-muted truncate">{a.clientName} · {MATERIAL_LABEL[a.material]} · {a.material === "VIDEO" ? `${a.videos} ${a.videos === 1 ? "vídeo" : "vídeos"}` : `${cars} ${cars === 1 ? "carrossel" : "carrosséis"} · ${mine.length} ${mine.length === 1 ? "item" : "itens"}`} · {fmtDate(a.createdAt)}</p></Link>
                  <div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-surface-2"><span className="bg-emerald-500" style={{ width: `${(ok / Math.max(1, mine.length)) * 100}%` }} /><span className="bg-brand" style={{ width: `${(change / Math.max(1, mine.length)) * 100}%` }} /></div>
                    <p className="mt-1.5 flex items-center gap-3 text-[11px] text-muted"><span className="inline-flex items-center gap-1"><Check size={12} className="text-emerald-500" />{ok} {ok === 1 ? "aprovado" : "aprovados"}</span><span className="inline-flex items-center gap-1"><PencilLine size={11} className="text-brand" />{change} {change === 1 ? "ajuste" : "ajustes"}</span><span className="ml-auto inline-flex items-center gap-1">{a.viewedAt && !a.respondedAt && <><Eye size={12} />aberto · </>}{fmtRelative(a.respondedAt ?? a.createdAt)}</span></p>
                  </div>
                  <div className="mt-auto flex gap-2">
                    <Link href={`/aprovacoes/${a.id}`} className="btn-secondary btn-sm flex-1">Abrir</Link>
                    {state !== "ENCERRADO" && <CopyLink path={approvalPath(a)} base={publicBase()} />}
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

/* Cliente Social Mídia: um cartão por cliente (no desenho da tela de Aprovações).
   Ao abrir o cartão aparecem todas as campanhas daquele cliente. */
import Link from "next/link";
import { Suspense } from "react";
import { CheckCheck, Clock3, Megaphone, PencilLine, Plus, Users } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { Badge, Empty, Kpi, PageHeader } from "@/components/ui";
import { fmtDate, fmtRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { publicBase } from "@/lib/approvals/shared";
import { clientPath } from "@/lib/social/shared";
import { activeClients, byClient, coverUrls, filterOptions, OVERALL_LABEL, OVERALL_TONE, socialCampaigns, type Overall } from "@/lib/social/list";
import { AutoRefresh } from "../aprovacoes/auto-refresh";
import { CopyLink } from "../aprovacoes/copy-link";
import { Filters } from "../aprovacoes/filters";
import { KindChips, SocialCard } from "./cards";

export const metadata = { title: "Cliente Social Mídia" };
export const dynamic = "force-dynamic";

const TABS: [string, string][] = [["", "Todas"], ["AGUARDANDO", "Aguardando"], ["AJUSTES", "Com ajustes"], ["APROVADO", "Aprovadas"]];
const MATERIALS: [string, string][] = [["", "Reels, carrosséis e posts"], ["reels", "Só reels"], ["carrossel", "Só carrosséis"], ["post", "Só posts"]];
const str = (v: unknown) => (typeof v === "string" ? v : "");

export default async function SocialPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePage("approvals.manage");
  const sp = await searchParams;
  const status = str(sp.status), listView = str(sp.ver) === "lista";
  const f = { cliente: str(sp.cliente), tipo: str(sp.tipo), periodo: str(sp.periodo), de: str(sp.de), ate: str(sp.ate) };
  const [rows, allRows, active] = await Promise.all([socialCampaigns(f), socialCampaigns(), activeClients()]);
  const withCampaign = byClient(f.cliente ? rows.filter((r) => r.key === f.cliente) : rows);
  // clientes ativos ainda sem campanha também aparecem (só quando não há filtro de material ou data)
  const dated = !!(f.tipo || f.periodo || f.de || f.ate);
  // um cliente ativo já tem cartão se alguma campanha é dele, pelo cadastro ou pelo mesmo nome digitado
  const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR");
  const seen = new Set(allRows.map((r) => r.key)), seenNames = new Set(allRows.map((r) => norm(r.c.clientName)));
  const empty = dated ? [] : active.filter((c) => !seen.has(c.key) && !seenNames.has(norm(c.name)) && (!f.cliente || f.cliente === c.key));
  const everyClient = [...withCampaign, ...empty.map((c) => ({ key: c.key, name: c.name, campaigns: [] as typeof rows, overall: "RASCUNHO" as Overall, total: 0, ok: 0, change: 0, kinds: { REELS: 0, CARROSSEL: 0, POST: 0 }, covers: [], last: c.since, link: "" }))];
  const list = status ? everyClient.filter((c) => c.overall === status) : everyClient;
  const urls = await coverUrls(list.flatMap((c) => c.covers));
  const count = (s: Overall) => everyClient.filter((c) => c.overall === s).length;
  const keep = new URLSearchParams(Object.entries({ ...f, ver: str(sp.ver) }).filter(([, v]) => v) as [string, string][]);
  const tabHref = (k: string) => { const q = new URLSearchParams(keep); if (k) q.set("status", k); return `/social-midia${q.size ? `?${q}` : ""}`; };
  const filtered = [...keep.keys()].some((k) => k !== "ver");

  return (
    <div data-testid="social-list">
      <PageHeader title="Cliente Social Mídia" subtitle="Reels, carrosséis e posts de cada cliente: ele aprova ou pede ajuste pelo link e a resposta chega aqui."
        actions={<Link href="/social-midia/nova" className="btn-primary btn-sm" data-testid="social-new"><Plus size={14} />Nova campanha</Link>} />
      <AutoRefresh active={count("AGUARDANDO") > 0} seconds={30} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Aguardando o cliente" value={count("AGUARDANDO")} icon={Clock3} tone="amber" />
        <Kpi label="Com ajustes pedidos" value={count("AJUSTES")} icon={PencilLine} tone="brand" />
        <Kpi label="Tudo aprovado" value={count("APROVADO")} icon={CheckCheck} tone="green" />
        <Kpi label={filtered ? "Clientes neste filtro" : "Clientes"} value={everyClient.length} icon={Users} tone="blue" />
      </div>
      <Suspense><Filters clients={filterOptions(active, allRows)} materials={MATERIALS} /></Suspense>
      <nav className="flex gap-1 overflow-x-auto border-b border-line mb-4">
        {TABS.map(([k, label]) => <Link key={k} href={tabHref(k)} className={cn("px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition", status === k ? "border-brand font-medium" : "border-transparent text-muted hover:text-fg")}>{label}</Link>)}
      </nav>
      {!list.length ? (
        <div className="card"><Empty icon={Megaphone} title={status || filtered ? "Nada neste filtro" : "Nenhuma campanha ainda"} hint={filtered ? "Mude o cliente, o material ou o período." : "Crie a campanha do cliente com os reels, carrosséis e posts, copie o link e mande no grupo do WhatsApp."}
          action={<Link href="/social-midia/nova" className="btn-primary btn-sm"><Plus size={14} />Nova campanha</Link>} /></div>
      ) : listView ? (
        <div className="card overflow-x-auto" data-testid="social-table">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted"><th className="px-4 py-3 font-medium">Cliente</th><th className="px-4 py-3 font-medium">Campanhas</th><th className="px-4 py-3 font-medium">Material</th><th className="px-4 py-3 font-medium">Situação</th><th className="px-4 py-3" /></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.key} className="border-b border-line last:border-0 hover:bg-surface-2/60" data-testid="social-row">
                  <td className="px-4 py-3 font-medium"><Link href={clientPath(c.key)} className="hover:text-brand">{c.name}</Link></td>
                  <td className="px-4 py-3">{c.campaigns.length ? <>{c.campaigns.length} {c.campaigns.length === 1 ? "campanha" : "campanhas"}<p className="text-xs text-muted">última em {fmtDate(c.campaigns[0].c.createdAt)}</p></> : <span className="text-muted">Nenhuma campanha ainda</span>}</td>
                  <td className="px-4 py-3 text-xs text-muted"><KindChips kinds={c.kinds} /></td>
                  <td className="whitespace-nowrap px-4 py-3">{c.campaigns.length ? <><Badge tone={OVERALL_TONE[c.overall]}>{OVERALL_LABEL[c.overall]}</Badge><p className="mt-1 text-xs text-muted">{c.ok} de {c.total} aprovados · {fmtRelative(c.last)}</p></> : <Badge tone="blue">Sem campanha</Badge>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right"><div className="inline-flex gap-2"><Link href={clientPath(c.key)} className="btn-secondary btn-sm">Abrir</Link>{c.total > 0 && <CopyLink path={c.link} base={publicBase()} />}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <SocialCard key={c.key} href={clientPath(c.key)} title={c.name} overall={c.overall} ok={c.ok} change={c.change} total={c.total} covers={c.covers} urls={urls} when={c.last} link={c.link} kinds={c.kinds}
              meta={c.campaigns.length ? <>{c.campaigns.length} {c.campaigns.length === 1 ? "campanha" : "campanhas"} · {c.total} {c.total === 1 ? "item" : "itens"} · {fmtDate(c.campaigns[0].c.createdAt)}</> : "Cliente ativo · nenhuma campanha ainda"} />
          ))}
        </ul>
      )}
    </div>
  );
}

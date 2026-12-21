/* Todas as campanhas de um cliente da Social Mídia, em cartões. */
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCheck, Clock3, Megaphone, PencilLine, Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { Empty, Kpi, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { activeClients, coverUrls, socialCampaigns, type Overall } from "@/lib/social/list";
import { AutoRefresh } from "../../../aprovacoes/auto-refresh";
import { KindChips, SocialCard } from "../../cards";

export const metadata = { title: "Cliente · Social Mídia" };
export const dynamic = "force-dynamic";

const TABS: [string, string][] = [["", "Todas"], ["AGUARDANDO", "Aguardando"], ["AJUSTES", "Com ajustes"], ["APROVADO", "Aprovadas"]];

export default async function SocialClientPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ status?: string }> }) {
  await requirePage("approvals.manage");
  const [{ key: raw }, { status = "" }] = await Promise.all([params, searchParams]);
  const key = decodeURIComponent(raw);
  const all = (await socialCampaigns()).filter((r) => r.key === key);
  // cliente ativo que ainda não tem campanha: a tela abre vazia, com o botão para criar a primeira
  const fresh = all.length ? null : (await activeClients()).find((c) => c.key === key);
  if (!all.length && !fresh) notFound();
  const list = status ? all.filter((r) => r.overall === status) : all;
  const urls = await coverUrls(list.flatMap((r) => r.covers.slice(0, 3)));
  const count = (s: Overall) => all.filter((r) => r.overall === s).length;
  const name = all[0]?.c.clientName ?? fresh!.name, clientId = all[0]?.c.clientId ?? fresh!.id;
  const kinds = { REELS: 0, CARROSSEL: 0, POST: 0, ...Object.fromEntries((["REELS", "CARROSSEL", "POST"] as const).map((k) => [k, all.reduce((n, r) => n + r.kinds[k], 0)])) };
  const base = `/social-midia/cliente/${encodeURIComponent(key)}`;

  return (
    <div data-testid="social-client">
      <Link href="/social-midia" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} />Cliente Social Mídia</Link>
      <PageHeader title={name} subtitle={<span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">{all.length} {all.length === 1 ? "campanha" : "campanhas"}<KindChips kinds={kinds} /></span>}
        actions={<Link href={`/social-midia/nova${clientId ? `?cliente=${clientId}` : `?nome=${encodeURIComponent(name)}`}`} className="btn-primary btn-sm" data-testid="social-new"><Plus size={14} />Nova campanha</Link>} />
      <AutoRefresh active={count("AGUARDANDO") > 0} seconds={30} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Aguardando o cliente" value={count("AGUARDANDO")} icon={Clock3} tone="amber" />
        <Kpi label="Com ajustes pedidos" value={count("AJUSTES")} icon={PencilLine} tone="brand" />
        <Kpi label="Aprovadas" value={count("APROVADO")} icon={CheckCheck} tone="green" />
        <Kpi label="Campanhas" value={all.length} icon={Megaphone} tone="blue" />
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-line mb-4">
        {TABS.map(([k, label]) => <Link key={k} href={k ? `${base}?status=${k}` : base} className={cn("px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition", status === k ? "border-brand font-medium" : "border-transparent text-muted hover:text-fg")}>{label}</Link>)}
      </nav>
      {!all.length ? <div className="card"><Empty icon={Megaphone} title="Nenhuma campanha ainda" hint="Crie a primeira campanha com os reels, carrosséis e posts. O cliente recebe o link e aprova na página da Forte Company."
        action={<Link href={`/social-midia/nova?cliente=${clientId}`} className="btn-primary btn-sm"><Plus size={14} />Nova campanha</Link>} /></div>
        : !list.length ? <div className="card"><Empty icon={Megaphone} title="Nada neste filtro" hint="Escolha outra aba para ver as outras campanhas." /></div> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((r) => (
            <SocialCard key={r.c.id} testid="social-campaign-card" href={`/social-midia/${r.c.id}`} title={r.c.name} overall={r.overall} ok={r.ok} change={r.change} total={r.total} covers={r.covers.slice(0, 3)} urls={urls} when={r.last} link={r.link} kinds={r.kinds}
              meta={<>{r.responsible ?? "Sem responsável"} · {r.total} {r.total === 1 ? "item" : "itens"} · {fmtDate(r.c.createdAt)}</>} />
          ))}
        </ul>
      )}
    </div>
  );
}

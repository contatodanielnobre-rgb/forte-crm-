import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { CheckCheck, Clock3, Megaphone, PencilLine, Plus } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { Badge, Empty, Kpi, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { STATE_LABEL, STATE_TONE, stageState, stageSummary, type StageState } from "@/lib/social/shared";
import { AutoRefresh } from "../aprovacoes/auto-refresh";

export const metadata = { title: "Cliente Social Mídia" };
export const dynamic = "force-dynamic";

const FILTERS: [string, string][] = [["", "Todas"], ["AGUARDANDO", "Aguardando o cliente"], ["AJUSTES", "Com alterações"], ["APROVADO", "Tudo aprovado"]];

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePage("approvals.manage");
  const { status = "" } = await searchParams;
  const campaigns = await db.select().from(t.socialCampaigns).orderBy(desc(t.socialCampaigns.createdAt));
  const ids = campaigns.map((c) => c.id);
  const [items, users] = await Promise.all([
    ids.length ? db.select().from(t.socialItems).where(inArray(t.socialItems.campaignId, ids)) : Promise.resolve([]),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users),
  ]);
  const rows = campaigns.map((c) => {
    const mine = items.filter((i) => i.campaignId === c.id);
    const script = stageState(mine, "ROTEIRO", c.scriptSentAt), delivery = stageState(mine, "ENTREGA", c.deliverySentAt);
    // situação geral: o que pede atenção primeiro
    const overall: StageState = [script, delivery].includes("AJUSTES") ? "AJUSTES" : [script, delivery].includes("AGUARDANDO") ? "AGUARDANDO" : script === "APROVADO" && (delivery === "APROVADO" || delivery === "VAZIO") ? "APROVADO" : "RASCUNHO";
    return { c, mine, script, delivery, overall, responsible: users.find((u) => u.id === c.responsibleId)?.name ?? "—" };
  });
  const list = status ? rows.filter((r) => r.overall === status) : rows;
  const count = (s: StageState) => rows.filter((r) => r.overall === s).length;

  return (
    <div data-testid="social-list">
      <PageHeader title="Cliente Social Mídia" subtitle="Roteiros e entregas do mês: o cliente aprova ou pede alteração pelo link do WhatsApp e a resposta chega aqui."
        actions={<Link href="/social-midia/nova" className="btn-primary btn-sm" data-testid="social-new"><Plus size={14} />Nova campanha</Link>} />
      <AutoRefresh active={count("AGUARDANDO") > 0} seconds={30} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Aguardando o cliente" value={count("AGUARDANDO")} icon={Clock3} tone="amber" />
        <Kpi label="Com alterações pedidas" value={count("AJUSTES")} icon={PencilLine} tone="brand" />
        <Kpi label="Tudo aprovado" value={count("APROVADO")} icon={CheckCheck} tone="green" />
        <Kpi label="Campanhas" value={rows.length} icon={Megaphone} tone="blue" />
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-line mb-4">
        {FILTERS.map(([k, label]) => <Link key={k} href={k ? `/social-midia?status=${k}` : "/social-midia"} className={cn("px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition", status === k ? "border-brand font-medium" : "border-transparent text-muted hover:text-fg")}>{label}</Link>)}
      </nav>
      {!list.length ? (
        <div className="card"><Empty icon={Megaphone} title={status ? "Nada neste filtro" : "Nenhuma campanha ainda"} hint="Crie a campanha do cliente com o conteúdo das semanas 1 a 4, copie a mensagem e mande no grupo do WhatsApp."
          action={<Link href="/social-midia/nova" className="btn-primary btn-sm"><Plus size={14} />Nova campanha</Link>} /></div>
      ) : (
        <div className="card overflow-x-auto" data-testid="social-table">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3 font-medium">Cliente</th><th className="px-4 py-3 font-medium">Campanha</th><th className="px-4 py-3 font-medium">Responsável</th>
              <th className="px-4 py-3 font-medium">1. Roteiro</th><th className="px-4 py-3 font-medium">2. Entrega</th><th className="px-4 py-3" />
            </tr></thead>
            <tbody>
              {list.map(({ c, mine, script, delivery, responsible }) => {
                const rs = stageSummary(mine, "ROTEIRO"), es = stageSummary(mine, "ENTREGA");
                return (
                  <tr key={c.id} className="border-b border-line last:border-0 hover:bg-surface-2/60" data-testid="social-row">
                    <td className="px-4 py-3 font-medium">{c.clientName}</td>
                    <td className="px-4 py-3"><Link href={`/social-midia/${c.id}`} className="font-medium hover:text-brand">{c.name}</Link><p className="text-xs text-muted">criada em {fmtDate(c.createdAt)}</p></td>
                    <td className="px-4 py-3">{responsible}</td>
                    <td className="whitespace-nowrap px-4 py-3"><Badge tone={STATE_TONE[script]}>{STATE_LABEL[script]}</Badge>{rs.total > 0 && <p className="mt-1 text-xs text-muted">{rs.ok} de {rs.total} aprovados{rs.change ? ` · ${rs.change} ${rs.change > 1 ? "alterações" : "alteração"}` : ""}</p>}</td>
                    <td className="whitespace-nowrap px-4 py-3"><Badge tone={STATE_TONE[delivery]}>{STATE_LABEL[delivery]}</Badge>{es.total > 0 && <p className="mt-1 text-xs text-muted">{es.ok} de {es.total} aprovados{es.change ? ` · ${es.change} ${es.change > 1 ? "alterações" : "alteração"}` : ""}</p>}</td>
                    <td className="px-4 py-3 text-right"><Link href={`/social-midia/${c.id}`} className="btn-secondary btn-sm">Abrir</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { asc, count, eq, gte, inArray, sql } from "drizzle-orm";
import { Building2, Bot, ClipboardList, ShieldAlert, CircleDollarSign } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Badge, Kpi, Empty } from "@/components/ui";
import { GLOBAL_LIMITS, OS_TOOLS, CRITICAL_ACTIONS } from "@/lib/os/catalog";

export const metadata = { title: "Forte OS · FORTE CRM" };
export const dynamic = "force-dynamic";

const STATUS_TONE = { ATIVO: "green", PAUSADO: "amber", INATIVO: "gray" } as const;

async function load() {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const [departments, agents, [openReq], [pending], [spend]] = await Promise.all([
    db.select().from(t.osDepartments).orderBy(asc(t.osDepartments.order)),
    db.select().from(t.osAgents),
    db.select({ n: count() }).from(t.osRequests).where(inArray(t.osRequests.status, ["NOVA", "TRIAGEM", "EM_EXECUCAO", "AGUARDANDO_APROVACAO"])),
    db.select({ n: count() }).from(t.osActionApprovals).where(eq(t.osActionApprovals.status, "PENDENTE")),
    db.select({ v: sql<string>`coalesce(sum(${t.osAgentRuns.costUsd}), 0)` }).from(t.osAgentRuns).where(gte(t.osAgentRuns.createdAt, today)),
  ]);
  return { departments, agents, openReq: openReq.n, pending: pending.n, spendToday: Number(spend.v) };
}

export default async function ForteOsPage() {
  await requirePage("os.view");
  let data: Awaited<ReturnType<typeof load>>;
  try { data = await load(); } catch {
    return <div className="p-6"><PageHeader title="Forte OS" /><Empty icon={Building2} title="A fundação do Forte OS ainda não foi aplicada neste banco." hint="Ela é criada pela migração 0200 no próximo deploy de produção." /></div>;
  }
  const { departments, agents, openReq, pending, spendToday } = data;
  const active = agents.filter((a) => a.status === "ATIVO").length;
  return (
    <div className="p-6 space-y-6">
      <PageHeader title="Forte OS" subtitle="Departamentos, agentes e governança. Tudo nesta página vem do banco; nada é simulado." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label="Departamentos" value={departments.length} icon={Building2} />
        <Kpi label="Agentes ativos" value={`${active} de ${agents.length}`} hint={active === 0 ? "IA ainda não conectada (Etapa 2)" : undefined} icon={Bot} tone={active ? "green" : "gray"} />
        <Kpi label="Demandas abertas" value={openReq} icon={ClipboardList} tone="blue" />
        <Kpi label="Aprovações pendentes" value={pending} icon={ShieldAlert} tone={pending ? "amber" : "gray"} hint={`Gasto de IA hoje: US$ ${spendToday.toFixed(2)}`} />
      </div>
      {departments.length === 0 ? (
        <Empty icon={Building2} title="Catálogo ainda não sincronizado." hint="O próximo deploy de produção grava os 13 departamentos e agentes." />
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {departments.map((d) => (
            <div key={d.id} className="card p-4 space-y-3">
              <div>
                <h3 className="font-semibold">{d.name}</h3>
                <p className="text-sm text-muted">{d.mission}</p>
              </div>
              {agents.filter((a) => a.departmentId === d.id).map((a) => (
                <details key={a.id} className="rounded-lg border border-line p-3">
                  <summary className="cursor-pointer flex items-center justify-between gap-2">
                    <span><strong>{a.name}</strong> · {a.roleTitle}</span>
                    <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge>
                  </summary>
                  <div className="mt-3 space-y-2 text-sm">
                    <p><b>Objetivo:</b> {a.objective}</p>
                    <p><b>Modelo:</b> {a.model ?? "sem IA"} · <b>Teto diário:</b> US$ {Number(a.dailyBudgetUsd).toFixed(2)}</p>
                    <p><b>Ferramentas:</b> {a.tools.map((k) => (OS_TOOLS as Record<string, { label: string }>)[k]?.label ?? k).join(" · ")}</p>
                    <p><b>Limites:</b> {a.limits.join(" ")}</p>
                    <p><b>KPIs:</b> {a.kpis.join(" · ")}</p>
                    <p><b>Entrega:</b> {a.deliveryFormat}</p>
                  </div>
                </details>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="card p-4 space-y-2">
        <h3 className="font-semibold flex items-center gap-2"><CircleDollarSign size={16} /> Regras que valem para todos os agentes</h3>
        <ul className="list-disc pl-5 text-sm space-y-1">{GLOBAL_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="text-sm text-muted">Ações que sempre exigem aprovação do CEO: {Object.values(CRITICAL_ACTIONS).join("; ")}.</p>
      </div>
    </div>
  );
}

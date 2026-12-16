import Link from "next/link";
import { AlertTriangle, BadgeDollarSign, Eye, Lightbulb, MousePointerClick, Repeat, Target, TrendingDown, TrendingUp } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { Badge, Empty, Kpi, PageHeader } from "@/components/ui";
import { Bars, Lines } from "@/components/charts";
import { brl, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { accountReport, listAdAccounts, metaAdsConfigured, MetaAdsError, type AccountReport, type AdAccount } from "@/lib/meta-ads/client";
import { cpm, cpr, ctr, delta, RESULT_LABEL, type Insight, type Metrics } from "@/lib/meta-ads/insights";

export const metadata = { title: "Tráfego Pago" };
export const dynamic = "force-dynamic";

const PERIODS = [7, 14, 30] as const;
const STATUS: Record<string, { label: string; tone: "green" | "gray" | "amber" | "red" }> = {
  ACTIVE: { label: "Ativa", tone: "green" }, PAUSED: { label: "Pausada", tone: "gray" }, CAMPAIGN_PAUSED: { label: "Pausada", tone: "gray" },
  ARCHIVED: { label: "Arquivada", tone: "gray" }, IN_PROCESS: { label: "Em análise", tone: "amber" }, WITH_ISSUES: { label: "Com problema", tone: "red" },
};
const ACCOUNT_STATUS: Record<number, string> = { 2: "Desativada", 3: "Pagamento pendente", 7: "Em análise de risco", 9: "Em período de carência", 101: "Encerrada" };
const TONE_ICON = { red: AlertTriangle, amber: AlertTriangle, green: TrendingDown, blue: Lightbulb } as const;
const TONE_CLASS = { red: "border-red-500/30 bg-red-500/5", amber: "border-amber-500/30 bg-amber-500/5", green: "border-emerald-500/30 bg-emerald-500/5", blue: "border-blue-500/30 bg-blue-500/5" } as const;

const fmtNum = (v: number) => v.toLocaleString("pt-BR");
const fmtPct = (v: number) => `${v.toFixed(2).replace(".", ",")}%`;

/** variação com cor: para custos, subir é ruim (inverse) */
function Delta({ now, before, inverse }: { now: number | null; before: number | null; inverse?: boolean }) {
  const d = delta(now, before);
  if (d === null) return <span>sem base de comparação</span>;
  const good = inverse ? d < 0 : d > 0, Icon = d >= 0 ? TrendingUp : TrendingDown;
  return <span className={cn("inline-flex items-center gap-1", Math.abs(d) < 1 ? "text-muted" : good ? "text-emerald-500" : "text-red-500")}><Icon size={12} />{d >= 0 ? "+" : ""}{d.toFixed(0)}% vs. período anterior</span>;
}

export default async function TrafegoPage({ searchParams }: { searchParams: Promise<{ conta?: string; dias?: string }> }) {
  await requirePage("ads.view");
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.dias) as (typeof PERIODS)[number]) ? Number(sp.dias) : 7;

  const header = <PageHeader title="Tráfego Pago" subtitle="Campanhas Meta Ads dos clientes, ao vivo: investimento, resultados e o que fazer agora. Somente leitura — nada é alterado nas contas." />;

  if (!metaAdsConfigured()) {
    return <div>{header}<div className="card"><Empty icon={BadgeDollarSign} title="Conecte a Meta para ver as campanhas"
      hint="Na BM da agência, crie um Usuário do Sistema com acesso às contas de anúncios dos clientes, gere um token com a permissão ads_read e cadastre-o na Vercel como META_ADS_ACCESS_TOKEN. Depois faça um novo deploy." /></div></div>;
  }

  let accounts: AdAccount[] = [], report: AccountReport | null = null, error: string | null = null;
  try {
    accounts = await listAdAccounts();
    const selected = accounts.find((a) => a.id === sp.conta) ?? accounts[0];
    if (selected) report = await accountReport(selected.id, days);
  } catch (e) {
    error = e instanceof MetaAdsError ? e.message : "Não foi possível falar com a Meta agora. Tente de novo em instantes.";
  }
  const current = report?.account?.id ?? accounts[0]?.id;
  const href = (patch: { conta?: string; dias?: number }) => `/trafego?conta=${patch.conta ?? current ?? ""}&dias=${patch.dias ?? days}`;

  return (
    <div data-testid="trafego">
      {header}
      {error && <div className="card p-4 mb-4 border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">{error}</div>}
      {!error && !accounts.length && <div className="card"><Empty icon={BadgeDollarSign} title="Nenhuma conta de anúncios encontrada" hint="O token não tem acesso a nenhuma conta. Na BM, atribua as contas dos clientes ao Usuário do Sistema." /></div>}

      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <nav className="flex gap-1 overflow-x-auto bg-surface border border-line rounded-xl p-1" aria-label="Contas de anúncios">
            {accounts.map((a) => <Link key={a.id} href={href({ conta: a.id })} className={cn("px-3 h-8 grid place-items-center rounded-lg text-sm whitespace-nowrap", a.id === current ? "bg-brand text-white" : "text-muted hover:text-fg")} title={a.business ? `${a.business} · ${a.id}` : a.id}>{a.name}</Link>)}
          </nav>
          <nav className="flex bg-surface border border-line rounded-xl p-1" aria-label="Período">
            {PERIODS.map((d) => <Link key={d} href={href({ dias: d })} className={cn("px-3 h-8 grid place-items-center rounded-lg text-sm", d === days ? "bg-brand text-white" : "text-muted hover:text-fg")}>{d} dias</Link>)}
          </nav>
        </div>
      )}

      {report && <Report r={report} days={days} />}
    </div>
  );
}

function Report({ r, days }: { r: AccountReport; days: number }) {
  const { current: c, previous: p } = r.total;
  const label = r.mainKind ? RESULT_LABEL[r.mainKind] : null;
  const blocked = r.account && ACCOUNT_STATUS[r.account.status];
  const kpi = (m: Metrics) => ({ cpr: cpr(m), ctr: ctr(m), cpm: cpm(m) });
  const kc = kpi(c), kp = kpi(p);

  return (
    <>
      <p className="text-xs text-muted mb-3">
        {fmtDate(`${r.range.current.since}T12:00:00`)} a {fmtDate(`${r.range.current.until}T12:00:00`)} (últimos {days} dias completos), comparado com {fmtDate(`${r.range.previous.since}T12:00:00`)} a {fmtDate(`${r.range.previous.until}T12:00:00`)}.
      </p>
      {blocked && <div className="card p-4 mb-4 border-red-500/30 bg-red-500/5 text-sm"><b>Conta com restrição:</b> {blocked}. Resolva no Gerenciador de Negócios para os anúncios voltarem a rodar.</div>}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        <Kpi label="Investimento" value={brl(c.spend)} icon={BadgeDollarSign} hint={<Delta now={c.spend} before={p.spend} />} />
        <Kpi label={label ? `Resultados (${label.many})` : "Resultados"} value={fmtNum(c.results)} icon={Target} tone="green" hint={<Delta now={c.results} before={p.results} />} />
        <Kpi label={label?.cost ?? "Custo por resultado"} value={kc.cpr === null ? "—" : brl(kc.cpr)} icon={Target} tone="gold" hint={<Delta now={kc.cpr} before={kp.cpr} inverse />} />
        <Kpi label="CTR (cliques no link)" value={fmtPct(kc.ctr)} icon={MousePointerClick} tone="blue" hint={<Delta now={kc.ctr} before={kp.ctr} />} />
        <Kpi label="CPM" value={brl(kc.cpm)} icon={Eye} tone="gray" hint={<Delta now={kc.cpm} before={kp.cpm} inverse />} />
        <Kpi label="Frequência" value={c.frequency.toFixed(2).replace(".", ",")} icon={Repeat} tone={c.frequency >= 3 ? "amber" : "gray"} hint={`${fmtNum(c.reach)} pessoas alcançadas`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <div className="card p-4 lg:col-span-1" data-testid="trafego-insights">
          <h2 className="font-semibold mb-3 flex items-center gap-2"><Lightbulb size={16} className="text-gold" />O que fazer agora</h2>
          {!r.insights.length
            ? <p className="text-sm text-muted">Nenhum alerta no período. Campanhas estáveis — mantenha os criativos que estão performando e siga testando novos.</p>
            : <ul className="space-y-2">{r.insights.slice(0, 8).map((i, n) => <InsightItem key={n} i={i} />)}</ul>}
        </div>
        <div className="card p-4 lg:col-span-2">
          <h2 className="font-semibold mb-1">Investimento por dia</h2>
          <Bars data={r.daily} keys={[{ key: "spend", name: "Investimento" }]} money height={200} />
          {label && <>
            <h2 className="font-semibold mt-4 mb-1 capitalize">{label.many} por dia</h2>
            <Lines data={r.daily} keys={[{ key: "results", name: label.many, color: "#10B981" }]} height={180} />
          </>}
        </div>
      </div>

      <div className="card overflow-x-auto" data-testid="trafego-campanhas">
        {!r.campaigns.length ? <Empty icon={BadgeDollarSign} title="Sem campanhas no período" hint="Nenhuma campanha ativa ou com gasto nesta conta nos dois períodos comparados." /> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3 font-medium">Campanha</th><th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium text-right">Investimento</th><th className="px-4 py-3 font-medium text-right">Resultados</th>
              <th className="px-4 py-3 font-medium text-right">Custo/resultado</th><th className="px-4 py-3 font-medium text-right">CTR</th>
              <th className="px-4 py-3 font-medium text-right">Frequência</th>
            </tr></thead>
            <tbody>
              {r.campaigns.map((row) => {
                const st = STATUS[row.status] ?? { label: row.status, tone: "gray" as const };
                const now = cpr(row.current), d = delta(now, cpr(row.previous));
                return (
                  <tr key={row.id} className="border-b border-line last:border-0 hover:bg-surface-2/60">
                    <td className="px-4 py-3"><p className="font-medium">{row.name}</p><p className="text-xs text-muted">{RESULT_LABEL[row.kind].many}</p></td>
                    <td className="px-4 py-3"><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td className="px-4 py-3 text-right tabular-nums">{brl(row.current.spend)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtNum(row.current.results)}</td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{now === null ? "—" : brl(now)}
                      {d !== null && <span className={cn("ml-1 text-xs", d > 0 ? "text-red-500" : "text-emerald-500")}>{d > 0 ? "▲" : "▼"}{Math.abs(d).toFixed(0)}%</span>}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmtPct(ctr(row.current))}</td>
                    <td className={cn("px-4 py-3 text-right tabular-nums", row.current.frequency >= 3 && "text-amber-500 font-medium")}>{row.current.frequency.toFixed(2).replace(".", ",")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function InsightItem({ i }: { i: Insight }) {
  const Icon = TONE_ICON[i.tone];
  return (
    <li className={cn("rounded-xl border p-3", TONE_CLASS[i.tone])}>
      <p className="text-sm font-medium flex items-start gap-2"><Icon size={14} className="mt-0.5 shrink-0" />{i.title}</p>
      {i.campaign && <p className="text-xs text-muted mt-0.5 ml-6">{i.campaign}</p>}
      <p className="text-xs mt-1 ml-6">{i.detail}</p>
    </li>
  );
}

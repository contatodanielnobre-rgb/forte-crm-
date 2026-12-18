import Link from "next/link";
import { BadgeDollarSign, Lightbulb, Search } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { AreaMoney, Lines } from "@/components/charts";
import { brl, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { accountReport, listAdAccounts, metaAdsConfigured, MetaAdsError, type AccountReport, type AdAccount } from "@/lib/meta-ads/client";
import { cpc, cpr, ctr, delta, RESULT_LABEL, type CampaignRow } from "@/lib/meta-ads/insights";
import { crmInsights, funnel, matchCampaign, roas, roi, salesByCampaign, type AttributedLead } from "@/lib/ads/attribution";
import { attributedLeads } from "@/lib/ads/attribution-db";
import { BmSelect } from "./bm-select";
import { Delta, FunnelCard, InsightItem, Metric, Platforms, RoiRing, fmtNum, fmtPct, fmtX, type PlatformState } from "./parts";

export const metadata = { title: "Tráfego Pago" };
export const dynamic = "force-dynamic";

const APP_TZ = process.env.APP_TZ || "America/Fortaleza";
const PERIODS = [{ d: 1, label: "Ontem" }, { d: 7, label: "7 dias" }, { d: 15, label: "15 dias" }, { d: 30, label: "30 dias" }, { d: 90, label: "90 dias" }] as const;
const STATUS: Record<string, { label: string; tone: "green" | "gray" | "amber" | "red" }> = {
  ACTIVE: { label: "Ativa", tone: "green" }, PAUSED: { label: "Pausada", tone: "gray" }, CAMPAIGN_PAUSED: { label: "Pausada", tone: "gray" },
  ARCHIVED: { label: "Arquivada", tone: "gray" }, IN_PROCESS: { label: "Em análise", tone: "amber" }, WITH_ISSUES: { label: "Com problema", tone: "amber" },
};
const ACCOUNT_STATUS: Record<number, string> = { 2: "Desativada", 3: "Pagamento pendente", 7: "Em análise de risco", 9: "Em período de carência", 101: "Encerrada" };
const ORDERS = { investimento: "Maior investimento", custo: "Menor custo por resultado", resultados: "Mais resultados", roas: "Maior ROAS" } as const;
type Order = keyof typeof ORDERS;
type Sp = { bm?: string; conta?: string; dias?: string; q?: string; status?: string; ordem?: string };
const NO_BM = "Sem BM identificada";

function platforms(meta: { configured: boolean; accounts: number; error: boolean }): PlatformState[] {
  return [
    !meta.configured ? { name: "Meta Ads", status: "off", label: "Não conectado", detail: "Facebook e Instagram. Falta cadastrar o META_ADS_ACCESS_TOKEN na Vercel." }
      : meta.error ? { name: "Meta Ads", status: "pending", label: "Com erro", detail: "O token foi recusado ou expirou. Gere um novo na BM." }
      : { name: "Meta Ads", status: "on", label: "Conectado", detail: `${meta.accounts} conta(s) de anúncios · dados ao vivo da API oficial` },
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN
      ? { name: "Google Ads", status: "pending", label: "Em configuração", detail: "Developer token cadastrado. Falta conectar a conta gerenciadora (MCC)." }
      : { name: "Google Ads", status: "off", label: "Não conectado", detail: "Pesquisa, Display e YouTube. Aguardando o developer token da conta MCC." },
    { name: "TikTok Ads", status: "soon", label: "Em breve", detail: "Integração prevista para a próxima etapa." },
    { name: "LinkedIn Ads", status: "soon", label: "Em breve", detail: "Integração prevista para a próxima etapa." },
  ];
}

export default async function TrafegoPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const user = await requirePage("ads.view");
  const sp = await searchParams;
  const days = PERIODS.find((p) => p.d === Number(sp.dias))?.d ?? 7;
  const header = <PageHeader title="Central de Inteligência de Tráfego" subtitle="Investimento, resultados, vendas e retorno das campanhas, ao vivo. Somente leitura — nada é alterado nas contas de anúncios." />;

  if (!metaAdsConfigured()) {
    return <div>{header}<Platforms items={platforms({ configured: false, accounts: 0, error: false })} />
      <div className="card"><Empty icon={BadgeDollarSign} title="Conecte a Meta para ver as campanhas"
        hint="Na BM da agência, crie um Usuário do Sistema com acesso às contas de anúncios dos clientes, gere um token com a permissão ads_read e cadastre-o na Vercel como META_ADS_ACCESS_TOKEN. Depois faça um novo deploy." /></div></div>;
  }

  let accounts: AdAccount[] = [], report: AccountReport | null = null, error: string | null = null;
  // contas agrupadas pelo BM dono (cliente); o nome do BM só vem se o token tiver business_management
  const bmOf = (a: AdAccount) => a.business || NO_BM;
  let bm = "", inBm: AdAccount[] = [];
  try {
    accounts = await listAdAccounts();
    const byConta = accounts.find((a) => a.id === sp.conta);
    bm = sp.bm && accounts.some((a) => bmOf(a) === sp.bm) ? sp.bm : byConta ? bmOf(byConta) : accounts[0] ? bmOf(accounts[0]) : "";
    inBm = accounts.filter((a) => bmOf(a) === bm);
    const selected = inBm.find((a) => a.id === sp.conta) ?? inBm[0];
    if (selected) report = await accountReport(selected.id, days);
  } catch (e) {
    error = e instanceof MetaAdsError ? e.message : "Não foi possível falar com a Meta agora. Tente de novo em instantes.";
  }
  const groups = [...new Set(accounts.map(bmOf))].sort((a, b) => (a === NO_BM ? 1 : b === NO_BM ? -1 : a.localeCompare(b, "pt-BR")))
    .map((name) => ({ name, count: accounts.filter((a) => bmOf(a) === name).length }));
  const hasBm = accounts.some((a) => a.business);
  const current = report?.account?.id ?? sp.conta ?? inBm[0]?.id;
  const href = (patch: Partial<Sp>) => {
    const q = new URLSearchParams({ bm, conta: current ?? "", dias: String(days), ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), ...(sp.ordem ? { ordem: sp.ordem } : {}), ...patch } as Record<string, string>);
    return `/trafego?${q}`;
  };

  // vendas do CRM: só para quem enxerga o pipeline inteiro (gestores)
  const showSales = can(user.role, "pipeline.viewAll");
  let crm: { now: AttributedLead[]; before: AttributedLead[] } | null = null;
  if (report && showSales) {
    const [now, before] = await Promise.all([attributedLeads(report.range.current), attributedLeads(report.range.previous)]);
    crm = now && before ? { now, before } : null;
  }

  return (
    <div data-testid="trafego">
      {header}
      <Platforms items={platforms({ configured: true, accounts: accounts.length, error: !!error })} />
      {error && <div className="card p-4 mb-4 border-amber-500/40 bg-amber-500/10 text-sm">{error}</div>}
      {!error && !accounts.length && <div className="card"><Empty icon={BadgeDollarSign} title="Nenhuma conta de anúncios encontrada" hint="O token não tem acesso a nenhuma conta. Na BM, atribua as contas dos clientes ao Usuário do Sistema." /></div>}

      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
            {groups.length > 1 && <BmSelect groups={groups} value={bm} days={days} />}
            <nav className="flex gap-1 overflow-x-auto max-w-full bg-surface border border-line rounded-xl p-1" aria-label="Contas de anúncios do cliente">
              {inBm.map((a) => <Link key={a.id} href={href({ conta: a.id })} className={cn("px-3 h-9 grid place-items-center rounded-lg text-sm whitespace-nowrap", a.id === current ? "bg-brand text-white" : "text-muted hover:text-fg")} title={`${a.business ?? "Conta"} · ID ${a.id}`}>{a.name}</Link>)}
            </nav>
          </div>
          <nav className="flex flex-wrap bg-surface border border-line rounded-xl p-1" aria-label="Período">
            {PERIODS.map((p) => <Link key={p.d} href={href({ dias: String(p.d) })} aria-current={p.d === days ? "true" : undefined} className={cn("px-3 h-9 grid place-items-center rounded-lg text-sm", p.d === days ? "bg-brand text-white font-medium" : "text-muted hover:text-fg")}>{p.label}</Link>)}
          </nav>
        </div>
      )}

      {accounts.length > 0 && !hasBm && <p className="text-xs text-muted -mt-2 mb-4">Para separar as contas por cliente (BM), gere o token da Meta também com a permissão <code>business_management</code> e atualize o META_ADS_ACCESS_TOKEN na Vercel.</p>}
      {report && <Report r={report} days={days} sp={sp} href={href} crm={crm} showSales={showSales} />}
    </div>
  );
}

/** dd/mm no fuso do app — mesmo rótulo da série diária da Meta */
const dayLabel = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: APP_TZ, day: "2-digit", month: "2-digit" }).format(d);

function Report({ r, days, sp, href, crm, showSales }: { r: AccountReport; days: number; sp: Sp; href: (p: Partial<Sp>) => string; crm: { now: AttributedLead[]; before: AttributedLead[] } | null; showSales: boolean }) {
  const { current: c, previous: p } = r.total;
  const label = r.mainKind ? RESULT_LABEL[r.mainKind] : null;
  const blocked = r.account && ACCOUNT_STATUS[r.account.status];
  const list = r.campaigns.map((x) => ({ id: x.id, name: x.name }));

  // cruzamento com o CRM: só os leads que casam com campanhas desta conta
  const mine = (rows: AttributedLead[]) => rows.filter((l) => matchCampaign(l, list));
  const leadsNow = crm ? mine(crm.now) : [], leadsBefore = crm ? mine(crm.before) : [];
  const sales = salesByCampaign(leadsNow, list);
  const f = funnel(leadsNow), fb = funnel(leadsBefore);
  const revenue = f.revenue, revenueBefore = fb.revenue;
  const cpa = f.won ? c.spend / f.won : null, cpaBefore = fb.won ? p.spend / fb.won : null;
  const kpiRoas = roas(revenue, c.spend), kpiRoi = roi(revenue, c.spend);
  const conv = c.clicks ? (c.results / c.clicks) * 100 : 0, convBefore = p.clicks ? (p.results / p.clicks) * 100 : 0;
  const noSales = showSales && crm !== null && !leadsNow.length;

  // série diária: investimento (Meta) x faturamento (vendas do CRM no dia da venda)
  const revByDay = new Map<string, number>();
  for (const l of leadsNow) if (l.wonAt) revByDay.set(dayLabel(l.wonAt), (revByDay.get(dayLabel(l.wonAt)) ?? 0) + l.value);
  const daily = r.daily.map((d) => ({ ...d, revenue: revByDay.get(d.label) ?? 0 }));

  // tabela: busca, status e ordenação
  const q = (sp.q ?? "").trim().toLowerCase();
  const order: Order = (sp.ordem as Order) in ORDERS ? (sp.ordem as Order) : "investimento";
  const roasOf = (row: CampaignRow) => roas(sales.get(row.id)?.revenue ?? 0, row.current.spend);
  const rows = r.campaigns
    .filter((row) => !q || row.name.toLowerCase().includes(q))
    .filter((row) => sp.status === "ativas" ? row.status === "ACTIVE" : sp.status === "pausadas" ? row.status !== "ACTIVE" : true)
    .sort((a, b) => order === "custo" ? (cpr(a.current) ?? Infinity) - (cpr(b.current) ?? Infinity)
      : order === "resultados" ? b.current.results - a.current.results
      : order === "roas" ? (roasOf(b) ?? -1) - (roasOf(a) ?? -1)
      : b.current.spend - a.current.spend);

  const ranking = r.campaigns.filter((x) => x.current.results > 0).sort((a, b) => cpr(a.current)! - cpr(b.current)!).slice(0, 3);
  const rankRoas = r.campaigns.map((x) => ({ x, v: roasOf(x) })).filter((y) => y.v !== null).sort((a, b) => b.v! - a.v!).slice(0, 3);
  const alerts = [...crmInsights(r.campaigns.map((x) => ({ id: x.id, name: x.name, spend: x.current.spend })), sales), ...r.insights]
    .sort((a, b) => ({ red: 0, amber: 1, blue: 2, green: 3 })[a.tone] - ({ red: 0, amber: 1, blue: 2, green: 3 })[b.tone]);

  const sold = (v: React.ReactNode) => (showSales && crm ? v : "—");
  const salesHint = !showSales ? <span className="text-muted">visível para gestores</span> : !crm ? <span className="text-muted">aguardando atualização do banco</span> : undefined;

  return (
    <>
      <p className="text-xs text-muted mb-3">
        {fmtDate(`${r.range.current.since}T12:00:00`)} a {fmtDate(`${r.range.current.until}T12:00:00`)} ({days === 1 ? "ontem" : `últimos ${days} dias completos`}), comparado com {fmtDate(`${r.range.previous.since}T12:00:00`)} a {fmtDate(`${r.range.previous.until}T12:00:00`)} · atualizado às {new Intl.DateTimeFormat("pt-BR", { timeZone: APP_TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(r.fetchedAt))}
      </p>
      {blocked && <div className="card p-4 mb-4 border-amber-500/40 bg-amber-500/10 text-sm"><b>Conta com restrição:</b> {blocked}. Resolva no Gerenciador de Negócios para os anúncios voltarem a rodar.</div>}

      <section aria-label="Indicadores principais" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
        <Metric highlight label="Investimento" value={brl(c.spend)} hint={<Delta neutral now={c.spend} before={p.spend} />} />
        <Metric label={label ? `Leads / ${label.many}` : "Resultados"} value={fmtNum(c.results)} hint={<Delta now={c.results} before={p.results} />} />
        <Metric label={label?.cost ?? "Custo por lead (CPL)"} value={cpr(c) === null ? "—" : brl(cpr(c))} hint={<Delta inverse now={cpr(c)} before={cpr(p)} />} />
        <Metric label="Custo por venda (CPA)" value={sold(cpa === null ? "—" : brl(cpa))} hint={salesHint ?? <Delta inverse now={cpa} before={cpaBefore} />} help="Investimento ÷ vendas no CRM vindas destas campanhas" />
        <Metric highlight label="Faturamento (CRM)" value={sold(brl(revenue))} hint={salesHint ?? <Delta now={revenue} before={revenueBefore} />} help="Valor das vendas ganhas no CRM de leads destas campanhas" />
        <Metric label="ROAS" value={sold(fmtX(kpiRoas))} hint={salesHint ?? <Delta now={kpiRoas} before={roas(revenueBefore, p.spend)} />} help="Faturamento ÷ investimento" />
        <Metric label="ROI" value={sold(fmtX(kpiRoi))} hint={salesHint ?? <Delta now={kpiRoi} before={roi(revenueBefore, p.spend)} />} help="(Faturamento − investimento) ÷ investimento" />
        <Metric label="Conversão (clique → lead)" value={fmtPct(conv)} hint={<Delta now={conv} before={convBefore} />} />
        <Metric label="Cliques no link" value={fmtNum(c.clicks)} hint={<Delta now={c.clicks} before={p.clicks} />} />
        <Metric label="Impressões" value={fmtNum(c.impressions)} hint={<Delta now={c.impressions} before={p.impressions} />} />
      </section>

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <div className="card p-4 lg:col-span-2 min-w-0">
          <h2 className="font-semibold mb-1">{showSales && crm ? "Investimento x Faturamento" : "Investimento por dia"}</h2>
          <AreaMoney data={daily} keys={showSales && crm ? [{ key: "revenue", name: "Faturamento", color: "#E74E6B" }, { key: "spend", name: "Investimento", color: "#71717A" }] : [{ key: "spend", name: "Investimento", color: "#D91E3A" }]} height={240} />
          {label && <>
            <h2 className="font-semibold mt-4 mb-1 capitalize">{label.many} por dia</h2>
            <Lines data={r.daily} keys={[{ key: "results", name: label.many, color: "#D91E3A" }]} height={170} />
          </>}
        </div>
        {showSales && crm ? <RoiRing spend={c.spend} revenue={revenue} /> : (
          <div className="card p-4"><h2 className="font-semibold mb-2">Retorno do período</h2><p className="text-sm text-muted">{!showSales ? "Faturamento, ROAS e ROI aparecem para gestores." : "O cruzamento com as vendas do CRM liga assim que o banco for atualizado no próximo deploy de produção."}</p></div>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <div className="lg:col-span-2 min-w-0">
          {showSales && crm && <FunnelCard clicks={c.clicks} f={f}
            note={noSales ? "Nenhum lead do CRM veio de campanhas desta conta no período. O funil aparece para contas cujos leads entram no FORTE CRM (ex.: a conta da própria Forte Company) com UTM ou ID da campanha." : undefined} />}
          {(!showSales || !crm) && <div className="card p-4"><h2 className="font-semibold mb-1">Funil Tráfego + CRM</h2><p className="text-sm text-muted">{salesHint}</p></div>}
        </div>
        <div className="card p-4" data-testid="trafego-insights">
          <h2 className="font-semibold mb-3 flex items-center gap-2"><Lightbulb size={16} className="text-brand" />O que fazer agora</h2>
          {!alerts.length
            ? <p className="text-sm text-muted">Nenhum alerta no período. Campanhas estáveis — mantenha os criativos que estão performando e siga testando novos.</p>
            : <ul className="space-y-2">{alerts.slice(0, 8).map((i, n) => <InsightItem key={n} i={i} />)}</ul>}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4 mb-4">
        <div className="card p-4">
          <h2 className="font-semibold mb-3">{label?.cost ? `Menor ${label.cost.toLowerCase()}` : "Menor custo por resultado"}</h2>
          {!ranking.length ? <p className="text-sm text-muted">Sem resultados no período.</p> : <ol className="space-y-2 text-sm">{ranking.map((x, i) => <li key={x.id} className="flex justify-between gap-3"><span className="truncate">{i + 1}. {x.name}</span><span className="font-semibold text-brand tabular-nums whitespace-nowrap">{brl(cpr(x.current))}</span></li>)}</ol>}
        </div>
        <div className="card p-4">
          <h2 className="font-semibold mb-3">Maior ROAS (vendas no CRM)</h2>
          {!showSales || !crm ? <p className="text-sm text-muted">{salesHint}</p> : !rankRoas.length ? <p className="text-sm text-muted">Nenhuma venda ligada a campanhas desta conta no período.</p>
            : <ol className="space-y-2 text-sm">{rankRoas.map(({ x, v }, i) => <li key={x.id} className="flex justify-between gap-3"><span className="truncate">{i + 1}. {x.name}</span><span className="font-semibold text-brand tabular-nums">{fmtX(v)}</span></li>)}</ol>}
        </div>
      </div>

      <section className="card" data-testid="trafego-campanhas">
        <form method="get" action="/trafego" className="flex flex-wrap items-center gap-2 p-4 border-b border-line">
          <h2 className="font-semibold mr-auto">Campanhas</h2>
          <input type="hidden" name="bm" value={sp.bm ?? ""} /><input type="hidden" name="conta" value={r.account?.id ?? sp.conta ?? ""} /><input type="hidden" name="dias" value={days} />
          <label className="relative"><span className="sr-only">Buscar campanha</span><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar campanha" className="input pl-8 w-48" /></label>
          <label><span className="sr-only">Status</span><select name="status" defaultValue={sp.status ?? ""} className="input w-36"><option value="">Todos os status</option><option value="ativas">Ativas</option><option value="pausadas">Pausadas</option></select></label>
          <label><span className="sr-only">Ordenar por</span><select name="ordem" defaultValue={order} className="input w-52">{Object.entries(ORDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <button className="btn-primary h-10">Filtrar</button>
          {(sp.q || sp.status || sp.ordem) && <Link href={href({ q: "", status: "", ordem: "" })} className="text-sm text-muted hover:text-fg">Limpar</Link>}
        </form>
        <div className="overflow-x-auto">
          {!rows.length ? <Empty icon={BadgeDollarSign} title={r.campaigns.length ? "Nenhuma campanha com esse filtro" : "Sem campanhas no período"} hint={r.campaigns.length ? "Mude a busca ou o status." : "Nenhuma campanha ativa ou com gasto nesta conta nos dois períodos comparados."} /> : (
            <table className="w-full text-sm min-w-[1100px]">
              <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <th scope="col" className="px-4 py-3 font-medium">Campanha</th><th scope="col" className="px-3 py-3 font-medium">Status</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">Orç. diário</th><th scope="col" className="px-3 py-3 font-medium text-right">Investido</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">Impressões</th><th scope="col" className="px-3 py-3 font-medium text-right">Cliques</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">CTR</th><th scope="col" className="px-3 py-3 font-medium text-right">CPC</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">Resultados</th><th scope="col" className="px-3 py-3 font-medium text-right">Custo/res.</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">Vendas</th><th scope="col" className="px-3 py-3 font-medium text-right">Faturamento</th>
                <th scope="col" className="px-3 py-3 font-medium text-right">ROAS</th><th scope="col" className="px-3 py-3 font-medium text-right">Freq.</th>
              </tr></thead>
              <tbody>
                {rows.map((row) => {
                  const st = STATUS[row.status] ?? { label: row.status, tone: "gray" as const };
                  const now = cpr(row.current), d = delta(now, cpr(row.previous)), s = sales.get(row.id), rr = roasOf(row);
                  return (
                    <tr key={row.id} className="border-b border-line last:border-0 hover:bg-surface-2/60">
                      <th scope="row" className="px-4 py-3 text-left font-normal"><p className="font-medium">{row.name}</p><p className="text-xs text-muted">{RESULT_LABEL[row.kind].many}</p></th>
                      <td className="px-3 py-3"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="px-3 py-3 text-right tabular-nums">{row.dailyBudget ? brl(row.dailyBudget) : <span className="text-muted" title="Orçamento definido nos conjuntos de anúncios">—</span>}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{brl(row.current.spend)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{fmtNum(row.current.impressions)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{fmtNum(row.current.clicks)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{fmtPct(ctr(row.current))}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{row.current.clicks ? brl(cpc(row.current)) : "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{fmtNum(row.current.results)}</td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">{now === null ? "—" : brl(now)}
                        {d !== null && <span className={cn("ml-1 text-xs", d > 0 ? "text-amber-500" : "text-emerald-500")}>{d > 0 ? "▲" : "▼"}{Math.abs(d).toFixed(0)}%</span>}</td>
                      <td className={cn("px-3 py-3 text-right tabular-nums", s && s.leads >= 10 && !s.won && "text-amber-500 font-medium")}>{sold(s ? `${s.won}/${s.leads}` : "0")}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{sold(brl(s?.revenue ?? 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums font-semibold text-brand">{sold(fmtX(rr))}</td>
                      <td className={cn("px-3 py-3 text-right tabular-nums", row.current.frequency >= 3 && "text-amber-500 font-medium")}>{row.current.frequency.toFixed(2).replace(".", ",")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {showSales && crm && <p className="text-xs text-muted px-4 py-3 border-t border-line">Vendas = vendas ganhas / leads no CRM vindos da campanha (ligados pelo ID da campanha ou pela UTM com o nome da campanha).</p>}
      </section>
    </>
  );
}

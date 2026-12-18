import Link from "next/link";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";
import { Clapperboard, Send, ArrowLeft } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { CREATIVE_STAGES, type CreativeStage } from "@/db/schema";
import { FORMATS, STAGE_LABEL, STAGE_TONE, creativeMetrics, totals } from "@/lib/ads/creatives";
import { createCreative, requestCreative, updateCreative } from "./actions";

export const metadata = { title: "Criativos · Tráfego Pago" };
export const dynamic = "force-dynamic";

type Sp = { cliente?: string; etapa?: string; plataforma?: string; campanha?: string };
const brl = (n: number | null) => (n === null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const num = (n: number | null, d = 0) => (n === null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: d }));

function Fields({ c, clients }: { c?: typeof t.adCreatives.$inferSelect; clients: { id: string; name: string }[] }) {
  const v = (k: keyof typeof t.adCreatives.$inferSelect) => (c?.[k] ?? "") as string | number;
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
      <label className="lg:col-span-2">Nome<input name="name" required defaultValue={v("name")} className="input mt-1" /></label>
      <label>Cliente<select name="clientId" defaultValue={v("clientId")} className="input mt-1"><option value="">—</option>{clients.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label>Plataforma<select name="platform" defaultValue={v("platform") || "Meta"} className="input mt-1">{["Meta", "Google", "TikTok", "LinkedIn"].map((p) => <option key={p}>{p}</option>)}</select></label>
      <label>Campanha<input name="campaign" defaultValue={v("campaign")} className="input mt-1" /></label>
      <label>Conjunto de anúncios<input name="adSet" defaultValue={v("adSet")} className="input mt-1" /></label>
      <label>Objetivo<input name="objective" defaultValue={v("objective")} placeholder="ex.: mensagens, cadastros" className="input mt-1" /></label>
      <label>Formato<select name="format" defaultValue={v("format") || "Vídeo"} className="input mt-1">{FORMATS.map((f) => <option key={f}>{f}</option>)}</select></label>
      <label>Publicado em<input type="date" name="publishedAt" defaultValue={v("publishedAt")} className="input mt-1" /></label>
      <label>Investimento (R$)<input name="spend" inputMode="decimal" defaultValue={c ? Number(c.spend) : ""} className="input mt-1" /></label>
      <label>Impressões<input name="impressions" inputMode="numeric" defaultValue={v("impressions")} className="input mt-1" /></label>
      <label>Cliques<input name="clicks" inputMode="numeric" defaultValue={v("clicks")} className="input mt-1" /></label>
      <label>Leads<input name="leads" inputMode="numeric" defaultValue={v("leads")} className="input mt-1" /></label>
      <label>Conversões<input name="conversions" inputMode="numeric" defaultValue={v("conversions")} className="input mt-1" /></label>
      <label>Receita atribuída (R$)<input name="revenue" inputMode="decimal" defaultValue={c ? Number(c.revenue) : ""} className="input mt-1" /></label>
      <label>Classificação<select name="stage" defaultValue={v("stage") || "EM_TESTE"} className="input mt-1">{CREATIVE_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></label>
      <label className="lg:col-span-2">Resultado do teste<input name="testResult" defaultValue={v("testResult")} className="input mt-1" /></label>
      <label className="lg:col-span-4">Observações<textarea name="notes" defaultValue={v("notes")} className="input mt-1" /></label>
    </div>
  );
}

export default async function CreativesPage({ searchParams }: { searchParams: Promise<Sp> }) {
  await requirePage("ads.view");
  const sp = await searchParams;
  const where: SQL[] = [];
  if (sp.cliente) where.push(eq(t.adCreatives.clientId, sp.cliente));
  if (sp.etapa && (CREATIVE_STAGES as readonly string[]).includes(sp.etapa)) where.push(eq(t.adCreatives.stage, sp.etapa as CreativeStage));
  if (sp.plataforma) where.push(eq(t.adCreatives.platform, sp.plataforma));
  if (sp.campanha) where.push(eq(t.adCreatives.campaign, sp.campanha));
  const [list, clients] = await Promise.all([
    db.query.adCreatives.findMany({ where: where.length ? and(...where) : undefined, with: { client: { columns: { name: true } } }, orderBy: [desc(t.adCreatives.updatedAt)] }),
    db.select({ id: t.clients.id, name: t.clients.name }).from(t.clients).where(eq(t.clients.isDemo, false)).orderBy(asc(t.clients.name)),
  ]);
  const tot = totals(list);
  const campaigns = [...new Set(list.map((c) => c.campaign).filter(Boolean))] as string[];

  return (
    <div className="space-y-5">
      <Link href="/trafego" className="text-sm text-muted hover:text-fg inline-flex items-center gap-1"><ArrowLeft size={14} /> Tráfego Pago</Link>
      <PageHeader title="Gestão de criativos" subtitle="Metodologia TESTE → PRÉ-ESCALA → ESCALA. Métricas lançadas à mão ou importadas; cálculos sem IA. Escalar gera pedido de aprovação do CEO." />

      <form className="card p-3 flex flex-wrap gap-3 items-end text-sm">
        <label>Cliente<select name="cliente" defaultValue={sp.cliente ?? ""} className="input mt-1 w-48"><option value="">Todos</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Classificação<select name="etapa" defaultValue={sp.etapa ?? ""} className="input mt-1 w-40"><option value="">Todas</option>{CREATIVE_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></label>
        <label>Plataforma<select name="plataforma" defaultValue={sp.plataforma ?? ""} className="input mt-1 w-32"><option value="">Todas</option>{["Meta", "Google", "TikTok", "LinkedIn"].map((p) => <option key={p}>{p}</option>)}</select></label>
        {campaigns.length > 0 && <label>Campanha<select name="campanha" defaultValue={sp.campanha ?? ""} className="input mt-1 w-48"><option value="">Todas</option>{campaigns.map((c) => <option key={c}>{c}</option>)}</select></label>}
        <button className="btn-secondary">Filtrar</button>
      </form>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        {[["Investimento", brl(tot.spend)], ["Impressões", num(tot.impressions)], ["Cliques", num(tot.clicks)], ["CTR", tot.ctr === null ? "—" : `${num(tot.ctr, 2)}%`],
          ["Leads", num(tot.leads)], ["CPL", brl(tot.cpl)], ["CPA", brl(tot.cpa)], ["ROAS", tot.roas === null ? "—" : `${num(tot.roas, 2)}x`]].map(([l, v]) => (
          <div key={l} className="card p-3"><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold">{v}</p></div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <details className="card p-4">
          <summary className="cursor-pointer font-medium flex items-center gap-2"><Send size={16} className="text-brand" /> Pedir novo criativo à Aninha (Social Media)</summary>
          <form action={requestCreative} className="grid gap-3 mt-3 text-sm">
            <label>Cliente<select name="clientId" className="input mt-1"><option value="">—</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>O que precisa (formato, oferta, gancho, referência)<textarea name="brief" required minLength={5} className="input mt-1" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label>Formato<select name="format" className="input mt-1">{FORMATS.map((f) => <option key={f}>{f}</option>)}</select></label>
              <label>Prazo<input type="date" name="dueAt" className="input mt-1" /></label>
            </div>
            <button className="btn-primary w-fit">Enviar pedido</button>
            <p className="text-xs text-muted">Cria a tarefa da Aninha com prazo e exige evidência na entrega. Quando ela concluir, o Pedro recebe a tarefa de subir e testar.</p>
          </form>
        </details>
        <details className="card p-4">
          <summary className="cursor-pointer font-medium flex items-center gap-2"><Clapperboard size={16} className="text-brand" /> Registrar criativo</summary>
          <form action={createCreative} className="mt-3 space-y-3"><Fields clients={clients} /><button className="btn-primary">Salvar criativo</button></form>
        </details>
      </div>

      {list.length === 0 ? <div className="card"><Empty icon={Clapperboard} title="Nenhum criativo registrado" hint="Registre os criativos em teste ou peça um novo à Social Media. Os números aqui vêm só do que for lançado." /></div> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted"><tr>{["Criativo", "Cliente", "Campanha", "Formato", "Publicado", "Invest.", "Impr.", "Cliques", "CTR", "Leads", "CPL", "Conv.", "Status"].map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((c) => {
                const m = creativeMetrics(c);
                return (
                  <tr key={c.id} className="border-t border-line align-top">
                    <td className="px-3 py-2 min-w-56">
                      <details><summary className="cursor-pointer font-medium">{c.name}</summary>
                        <form action={updateCreative.bind(null, c.id)} className="mt-3 space-y-3 min-w-[720px]"><Fields c={c} clients={clients} /><button className="btn-primary btn-sm">Salvar</button></form>
                      </details>
                      {c.testResult && <p className="text-xs text-muted mt-1">Teste: {c.testResult}</p>}
                    </td>
                    <td className="px-3 py-2">{c.client?.name ?? "—"}</td>
                    <td className="px-3 py-2">{c.campaign ?? "—"}</td>
                    <td className="px-3 py-2">{c.format}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.publishedAt ? c.publishedAt.split("-").reverse().join("/") : "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{brl(m.spend)}</td>
                    <td className="px-3 py-2">{num(c.impressions)}</td>
                    <td className="px-3 py-2">{num(c.clicks)}</td>
                    <td className="px-3 py-2">{m.ctr === null ? "—" : `${num(m.ctr, 2)}%`}</td>
                    <td className="px-3 py-2">{num(c.leads)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{brl(m.cpl)}</td>
                    <td className="px-3 py-2">{num(c.conversions)}</td>
                    <td className="px-3 py-2"><Badge tone={STAGE_TONE[c.stage]}>{STAGE_LABEL[c.stage]}</Badge></td>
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

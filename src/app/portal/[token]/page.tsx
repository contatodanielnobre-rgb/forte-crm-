/* Portal do cliente: página sem login, aberta pelo link secreto enviado ao cliente. Só leitura. */
import type { Metadata, Viewport } from "next";
import { CheckCircle2, Circle, Clock, CalendarDays, FileText, Wallet, MessageCircle, ArrowRight, Download, Sparkles } from "lucide-react";
import { portalData } from "@/lib/portal";
import { Brand, Unavailable } from "@/app/aprovar/[slug]/[token]/parts";
import { brl, fmtDate } from "@/lib/format";
import { PixCopy } from "./pix-copy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "Portal do cliente · Forte Company" },
  description: "Acompanhe o andamento do seu projeto com a Forte Company.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

const INST: Record<string, { label: string; cls: string }> = {
  PAGO: { label: "Pago", cls: "bg-emerald-50 text-emerald-700" },
  PARCIAL: { label: "Pago em parte", cls: "bg-amber-50 text-amber-700" },
  ATRASADO: { label: "Em atraso", cls: "bg-red-50 text-red-700" },
  PENDENTE: { label: "A vencer", cls: "bg-zinc-100 text-zinc-700" },
};
const APV: Record<string, { label: string; cls: string }> = {
  AGUARDANDO: { label: "Aguardando sua resposta", cls: "bg-amber-50 text-amber-700" },
  AJUSTES: { label: "Em ajuste pela equipe", cls: "bg-blue-50 text-blue-700" },
  APROVADO: { label: "Aprovado", cls: "bg-emerald-50 text-emerald-700" },
};

function Section({ icon: Icon, title, children }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Icon size={18} className="text-red-600" />{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await portalData(token);
  if (!d) return <Unavailable />;
  const pendingApprovals = d.approvals.filter((a) => a.status === "AGUARDANDO").length + d.social.reduce((s, c) => s + (c.pending ? 1 : 0), 0);
  const paid = d.installments.filter((i) => i.status === "PAGO").reduce((s, i) => s + Number(i.amount ?? 0), 0);
  const total = d.installments.reduce((s, i) => s + Number(i.amount ?? 0), 0);
  const overdue = d.installments.filter((i) => i.status === "ATRASADO");
  const wa = d.owner?.phone ? `https://wa.me/55${d.owner.phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")}` : null;

  return (
    <main className="min-h-dvh bg-zinc-50 text-zinc-900 [color-scheme:light]" data-testid="portal">
      <header className="bg-white border-b border-zinc-200">
        <div className="mx-auto max-w-3xl px-5 py-5 flex items-center justify-between gap-4">
          <Brand className="h-12" />
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"><MessageCircle size={16} />Falar com a Forte</a>}
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-5 py-6 space-y-5">
        <div>
          <p className="text-sm text-zinc-500">Portal do cliente</p>
          <h1 className="text-2xl font-semibold tracking-tight">Olá, {d.client.company || d.client.name}!</h1>
          <p className="mt-1 text-zinc-600">Aqui você acompanha tudo do seu projeto com a Forte Company{d.client.service ? ` (${d.client.service})` : ""}.{d.owner ? ` Seu contato: ${d.owner.name}.` : ""}</p>
        </div>

        {(pendingApprovals > 0 || overdue.length > 0) && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" data-testid="portal-pending">
            <p className="font-semibold">Precisamos de você</p>
            <ul className="mt-1 list-disc pl-5 space-y-0.5">
              {pendingApprovals > 0 && <li>{pendingApprovals === 1 ? "1 conteúdo aguarda sua aprovação." : `${pendingApprovals} conteúdos aguardam sua aprovação.`}</li>}
              {overdue.length > 0 && <li>{overdue.length === 1 ? "1 parcela está em atraso." : `${overdue.length} parcelas estão em atraso.`}</li>}
            </ul>
          </div>
        )}

        <Section icon={Sparkles} title="Andamento do projeto">
          <div className="flex items-center gap-3"><div className="h-2.5 flex-1 rounded-full bg-zinc-100"><div className="h-full rounded-full bg-red-600" style={{ width: `${d.progress}%` }} /></div><span className="text-sm font-semibold tabular-nums">{d.progress}%</span></div>
          <ul className="mt-4 space-y-3">{d.journey.map((s) => {
            const done = s.recurring ? s.status !== "PENDENTE" : s.status === "CONCLUIDO";
            const Icon = done ? CheckCircle2 : s.status === "EM_ANDAMENTO" ? Clock : Circle;
            return <li key={s.key} className="flex items-start gap-3"><Icon size={18} className={done ? "text-emerald-600 mt-0.5" : s.status === "EM_ANDAMENTO" ? "text-amber-500 mt-0.5" : "text-zinc-300 mt-0.5"} /><div><p className="font-medium text-sm">{s.label}{s.recurring && done ? <span className="text-zinc-500 font-normal"> · em andamento</span> : null}</p><p className="text-xs text-zinc-500">{s.description}</p></div></li>;
          })}</ul>
          {d.contract?.endDate && <p className="mt-4 text-xs text-zinc-500">Contrato vigente {d.contract.startDate ? `de ${fmtDate(d.contract.startDate)} ` : ""}até {fmtDate(d.contract.endDate)}.</p>}
        </Section>

        {(d.approvals.length > 0 || d.social.length > 0) && (
          <Section icon={CheckCircle2} title="Aprovações de conteúdo">
            <ul className="divide-y divide-zinc-100">
              {d.social.map((c) => <li key={c.id}><a href={c.href} className="flex items-center justify-between gap-3 py-3 hover:text-red-600"><div><p className="font-medium text-sm">{c.name}</p><p className="text-xs text-zinc-500">Roteiros e entregas de social mídia</p></div><span className="flex items-center gap-2">{c.pending > 0 ? <span className="rounded-full px-2 py-0.5 text-xs bg-amber-50 text-amber-700">{c.pending} para aprovar</span> : <span className="rounded-full px-2 py-0.5 text-xs bg-emerald-50 text-emerald-700">Em dia</span>}<ArrowRight size={16} /></span></a></li>)}
              {d.approvals.map((a) => <li key={a.id}><a href={a.href} className="flex items-center justify-between gap-3 py-3 hover:text-red-600"><p className="font-medium text-sm">{a.title}</p><span className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs ${APV[a.status]?.cls ?? "bg-zinc-100"}`}>{APV[a.status]?.label ?? a.status}</span><ArrowRight size={16} /></span></a></li>)}
            </ul>
          </Section>
        )}

        {d.appointments.length > 0 && (
          <Section icon={CalendarDays} title="Próximas reuniões">
            <ul className="space-y-2">{d.appointments.map((a) => <li key={a.id} className="flex items-center justify-between gap-3 text-sm"><div><p className="font-medium">{a.title}</p><p className="text-xs text-zinc-500">{fmtDate(a.startAt, "EEEE, dd/MM 'às' HH:mm")}</p></div>{a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="rounded-full border border-zinc-200 px-3 py-1 text-xs font-medium hover:border-red-600 hover:text-red-600">Entrar na reunião</a>}</li>)}</ul>
          </Section>
        )}

        <Section icon={FileText} title="Relatórios de resultados">
          {d.reports.length === 0 ? <p className="text-sm text-zinc-500">Os relatórios aparecem aqui assim que forem entregues.</p> : (
            <ul className="space-y-4">{d.reports.map((r) => (
              <li key={r.id} className="rounded-xl border border-zinc-100 p-4">
                <div className="flex items-start justify-between gap-3"><div><p className="font-medium text-sm">{r.title}</p><p className="text-xs text-zinc-500">{[r.periodLabel, r.deliveredAt ? `entregue em ${fmtDate(r.deliveredAt)}` : null].filter(Boolean).join(" · ")}</p></div></div>
                {Object.keys(r.indicators).length > 0 && <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">{Object.entries(r.indicators).map(([k, v]) => <div key={k} className="rounded-lg bg-zinc-50 px-3 py-2"><dt className="text-[11px] uppercase tracking-wide text-zinc-500">{k}</dt><dd className="font-semibold text-sm">{v}</dd></div>)}</dl>}
                {r.observations && <p className="mt-3 text-sm text-zinc-600 whitespace-pre-line">{r.observations}</p>}
                {r.files.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{r.files.map((f) => <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1 text-xs font-medium hover:border-red-600 hover:text-red-600"><Download size={12} />{f.name}</a>)}</div>}
              </li>))}</ul>
          )}
        </Section>

        {d.installments.length > 0 && (
          <Section icon={Wallet} title="Financeiro">
            <p className="text-sm text-zinc-600">Pago: <b>{brl(paid)}</b> de {brl(total)}</p>
            <ul className="mt-3 divide-y divide-zinc-100">{d.installments.map((i) => <li key={i.id} className="flex items-start justify-between gap-3 py-2.5 text-sm"><div><p className="font-medium">{i.description || (i.number === 0 ? "Entrada" : `Parcela ${i.number}`)}</p><p className="text-xs text-zinc-500">Vencimento {fmtDate(i.dueDate)}</p>{i.pix && <PixCopy code={i.pix} />}</div><div className="flex items-center gap-3"><span className="tabular-nums font-medium">{brl(i.amount)}</span><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${INST[i.status]?.cls ?? "bg-zinc-100"}`}>{INST[i.status]?.label ?? i.status}</span></div></li>)}</ul>
          </Section>
        )}

        <p className="pt-2 pb-6 text-center text-xs text-zinc-400">Este link é só seu. Não compartilhe com outras pessoas. · Forte Company · Marketing e Vendas</p>
      </div>
    </main>
  );
}

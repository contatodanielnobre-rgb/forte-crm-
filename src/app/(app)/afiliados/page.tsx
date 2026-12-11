import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { Handshake, Users, BadgeDollarSign, Wallet, CheckCircle2, UserPlus, Link2, Settings2, Eye } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader, Kpi, Badge, Empty, Field, SubmitButton } from "@/components/ui";
import { ModalButton } from "@/components/modal-button";
import { AffForm, AffButton } from "@/components/affiliates/forms";
import { brl, fmtDate, fmtDateTime, num } from "@/lib/format";
import { getBalance, referralStatus, syncCommissions } from "@/lib/affiliates/core";
import { getAffiliateSettings } from "@/lib/affiliates/settings";
import { appOrigin } from "@/lib/affiliates/origin";
import { createAffiliate, linkReferral, markWithdrawalPaid, rejectWithdrawal, saveProgramSettings, setAffiliateStatus } from "./actions";
import { CopyText } from "./copy-text";

export const metadata = { title: "Afiliados" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" }> = { ATIVO: { label: "Ativo", tone: "green" }, PENDENTE: { label: "Aguardando aprovação", tone: "amber" }, BLOQUEADO: { label: "Bloqueado", tone: "red" } };
const bankLine = (b: Record<string, string | null> | null) => b ? [b.pixKey ? `Pix: ${b.pixKey}` : null, [b.bankName, b.bankAgency && `ag. ${b.bankAgency}`, b.bankAccount && `cc ${b.bankAccount}`].filter(Boolean).join(" · ") || null, b.holderName && `${b.holderName}${b.holderDocument ? ` (${b.holderDocument})` : ""}`].filter(Boolean) : [];

export default async function AffiliatesPage() {
  const user = await requirePage("affiliates.view");
  const canPay = can(user.role, "affiliates.payouts");
  await syncCommissions();
  const [settings, affiliates, referrals, comms, withdrawals, leads, clients, origin] = await Promise.all([
    getAffiliateSettings(),
    db.select().from(t.affiliates).orderBy(desc(t.affiliates.createdAt)),
    db.select({ r: t.affiliateReferrals, clientStatus: t.clients.status, leadLost: t.pipelineStages.isLost, affName: t.affiliates.name })
      .from(t.affiliateReferrals).innerJoin(t.affiliates, eq(t.affiliates.id, t.affiliateReferrals.affiliateId))
      .leftJoin(t.clients, eq(t.clients.id, t.affiliateReferrals.clientId)).leftJoin(t.leads, eq(t.leads.id, t.affiliateReferrals.leadId)).leftJoin(t.pipelineStages, eq(t.pipelineStages.id, t.leads.stageId))
      .orderBy(desc(t.affiliateReferrals.createdAt)),
    db.select({ amount: t.affiliateCommissions.amount, referralId: t.affiliateCommissions.referralId, status: t.affiliateCommissions.status }).from(t.affiliateCommissions),
    db.select({ w: t.affiliateWithdrawals, name: t.affiliates.name, email: t.affiliates.email }).from(t.affiliateWithdrawals).innerJoin(t.affiliates, eq(t.affiliates.id, t.affiliateWithdrawals.affiliateId)).orderBy(desc(t.affiliateWithdrawals.requestedAt)),
    db.select({ id: t.leads.id, name: t.leads.name, company: t.leads.company }).from(t.leads).where(eq(t.leads.archived, false)).orderBy(desc(t.leads.createdAt)).limit(500),
    db.select({ id: t.clients.id, name: t.clients.name, company: t.clients.company, leadId: t.clients.leadId }).from(t.clients).orderBy(t.clients.name),
    appOrigin(),
  ]);
  const balances = new Map(await Promise.all(affiliates.map(async (a) => [a.id, await getBalance(a.id)] as const)));
  const active = comms.filter((c) => c.status === "ATIVA");
  const totalComm = active.reduce((s, c) => s + num(c.amount), 0);
  const pending = withdrawals.filter((x) => x.w.status === "PENDENTE");
  const paid = withdrawals.filter((x) => x.w.status === "PAGO").reduce((s, x) => s + num(x.w.amount), 0);
  const waiting = affiliates.filter((a) => a.status === "PENDENTE");
  const linkedLeadIds = new Set(referrals.map((r) => r.r.leadId).filter(Boolean));
  const linkedClientIds = new Set(referrals.map((r) => r.r.clientId).filter(Boolean));
  const clientLeadIds = new Set(clients.map((c) => c.leadId).filter(Boolean));
  const linkable = [
    ...clients.filter((c) => !linkedClientIds.has(c.id) && !(c.leadId && linkedLeadIds.has(c.leadId))).map((c) => ({ v: `client:${c.id}`, l: `Cliente · ${c.name}${c.company ? ` (${c.company})` : ""}` })),
    ...leads.filter((l) => !linkedLeadIds.has(l.id) && !clientLeadIds.has(l.id)).map((l) => ({ v: `lead:${l.id}`, l: `Lead · ${l.name}${l.company ? ` (${l.company})` : ""}` })),
  ];
  const activeAffs = affiliates.filter((a) => a.status === "ATIVO");

  return (
    <div className="space-y-5">
      <PageHeader title="Programa de afiliados" subtitle="Parceiros que indicam clientes para a Forte e ganham uma comissão única sobre o contrato de quem fechou."
        actions={<>
          <CopyText text={`${origin}/afiliado/entrar`} label="Copiar link do portal" />
          <ModalButton label="Ligar indicação" title="Ligar lead ou cliente a um afiliado" className="btn-secondary" icon={<Link2 size={16} />}>
            <AffForm action={linkReferral} success="Indicação registrada." className="space-y-3">
              <p className="text-xs text-muted">Use quando a indicação chegou por fora do link (WhatsApp, conversa). A comissão nasce no primeiro pagamento do cliente feito a partir da data informada.</p>
              <Field label="Afiliado"><select name="affiliateId" className="input" required defaultValue=""><option value="" disabled>Escolha...</option>{activeAffs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
              <Field label="Lead ou cliente"><select name="target" className="input" required defaultValue=""><option value="" disabled>Escolha...</option>{linkable.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select></Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Comissão %"><input name="commissionPercent" type="number" step="0.5" min={0} max={100} className="input" defaultValue={settings.defaultCommission} /></Field>
                <Field label="Desconto %"><input name="discountPercent" type="number" step="0.5" min={0} max={100} className="input" defaultValue={0} /></Field>
                <Field label="Conta desde"><input name="since" type="date" className="input" /></Field>
              </div>
              <div className="flex justify-end"><SubmitButton>Ligar</SubmitButton></div>
            </AffForm>
          </ModalButton>
          <ModalButton label="Novo afiliado" title="Cadastrar afiliado" className="btn-primary" icon={<UserPlus size={16} />}>
            <AffForm action={createAffiliate} success="Afiliado cadastrado. Envie o e-mail e a senha inicial para ele." className="space-y-3">
              <Field label="Nome"><input name="name" className="input" required /></Field>
              <div className="grid grid-cols-2 gap-3"><Field label="E-mail (login)"><input name="email" type="email" className="input" required /></Field><Field label="WhatsApp"><input name="phone" className="input" /></Field></div>
              <div className="grid grid-cols-2 gap-3"><Field label="CPF/CNPJ"><input name="document" className="input" /></Field><Field label="Senha inicial"><input name="password" className="input" minLength={8} placeholder="Mín. 8, com letras e números" required /></Field></div>
              <Field label="% total para dividir" hint={`Vazio = padrão do programa (${settings.maxPercent}%).`}><input name="maxPercent" type="number" step="0.5" min={0} max={100} className="input" /></Field>
              <Field label="Observações"><textarea name="notes" className="input" rows={2} /></Field>
              <div className="flex justify-end"><SubmitButton>Cadastrar</SubmitButton></div>
            </AffForm>
          </ModalButton>
        </>} />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Afiliados ativos" value={activeAffs.length} hint={waiting.length ? `${waiting.length} aguardando aprovação` : undefined} icon={Handshake} />
        <Kpi label="Indicações" value={referrals.length} hint={`${referrals.filter((r) => r.r.clientId).length} viraram clientes`} icon={Users} tone="blue" />
        <Kpi label="Comissões geradas" value={brl(totalComm)} hint={`${active.length} indicações que já pagaram`} icon={BadgeDollarSign} tone="gold" />
        <Kpi label="Saques a pagar" value={brl(pending.reduce((s, x) => s + num(x.w.amount), 0))} hint={`${pending.length} pedidos`} icon={Wallet} tone={pending.length ? "amber" : "gray"} />
        <Kpi label="Já pago aos afiliados" value={brl(paid)} icon={CheckCircle2} tone="green" />
      </div>

      {pending.length > 0 && (
        <div className="card border-amber-500/40">
          <p className="p-4 border-b border-line font-medium flex items-center gap-2"><Wallet size={16} className="text-amber-500" /> Pedidos de saque ({pending.length})</p>
          <ul className="divide-y divide-line">
            {pending.map(({ w, name }) => (
              <li key={w.id} className="p-4 flex flex-wrap items-center gap-3 text-sm">
                <div className="flex-1 min-w-[220px]"><p className="font-medium">{name} · <span className="tabular-nums">{brl(w.amount)}</span></p><p className="text-xs text-muted">Pedido em {fmtDateTime(w.requestedAt)}</p>{bankLine(w.bank).map((l) => <p key={l} className="text-xs">{l}</p>)}{w.invoiceUrl ? <a href={w.invoiceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">📄 Nota fiscal: {w.invoiceName ?? "abrir"}</a> : <p className="mt-1 text-xs text-amber-600">Sem nota fiscal anexada</p>}</div>
                {canPay ? (<div className="flex gap-2">
                  <ModalButton label="Recusar" title={`Recusar saque de ${name}`} className="btn-danger btn-sm" size="sm">
                    <AffForm action={rejectWithdrawal.bind(null, w.id)} success="Saque recusado. O valor volta para o saldo do afiliado." className="space-y-3">
                      <Field label="Motivo (o afiliado verá)"><textarea name="notes" className="input" rows={3} required /></Field>
                      <div className="flex justify-end"><SubmitButton>Recusar saque</SubmitButton></div>
                    </AffForm>
                  </ModalButton>
                  <ModalButton label="Marcar como pago" title={`Pagar ${brl(w.amount)} para ${name}`} className="btn-primary btn-sm" size="sm">
                    <AffForm action={markWithdrawalPaid.bind(null, w.id)} success="Saque marcado como pago." className="space-y-3">
                      <p className="text-sm">Faça o Pix/transferência e anexe o comprovante. O afiliado verá no painel dele.</p>
                      <Field label="Comprovante"><input type="file" name="receipt" accept="image/*,application/pdf" className="text-xs" /></Field>
                      <Field label="Observação (opcional)"><input name="notes" className="input" /></Field>
                      <div className="flex justify-end"><SubmitButton>Confirmar pagamento</SubmitButton></div>
                    </AffForm>
                  </ModalButton>
                </div>) : <Badge tone="amber">Aguardando o administrador</Badge>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card overflow-hidden">
        <p className="p-4 border-b border-line font-medium">Afiliados</p>
        {affiliates.length === 0 ? <Empty icon={Handshake} title="Nenhum afiliado ainda" hint="Cadastre um afiliado ou envie o link do portal para ele se cadastrar." /> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Afiliado</th><th>Situação</th><th>Indicações</th><th>Contas ativas</th><th>Comissão total</th><th>Saldo disponível</th><th /></tr></thead><tbody>
            {affiliates.map((a) => { const b = balances.get(a.id)!; return (
              <tr key={a.id}>
                <td><Link href={`/afiliados/${a.id}`} className="font-medium hover:text-brand">{a.name}</Link><p className="text-xs text-muted">{a.email}{a.phone ? ` · ${a.phone}` : ""}</p></td>
                <td><Badge tone={STATUS[a.status]?.tone ?? "amber"}>{STATUS[a.status]?.label ?? a.status}</Badge></td>
                <td className="tabular-nums">{referrals.filter((r) => r.r.affiliateId === a.id).length}</td>
                <td className="tabular-nums">{b.activeAccounts}</td>
                <td className="tabular-nums">{brl(b.total)}</td>
                <td className="tabular-nums">{brl(b.available)}</td>
                <td className="text-right whitespace-nowrap space-x-1">
                  {a.status === "PENDENTE" && <AffButton action={setAffiliateStatus.bind(null, a.id, "ATIVO")} className="btn-primary btn-sm" success="Afiliado aprovado. Ele já pode entrar no portal.">Aprovar</AffButton>}
                  <Link href={`/afiliados/${a.id}`} className="btn-ghost btn-sm"><Eye size={14} /> Painel</Link>
                </td>
              </tr>
            ); })}
          </tbody></table></div>
        )}
      </div>

      <div className="card overflow-hidden">
        <p className="p-4 border-b border-line font-medium">Últimas indicações</p>
        {referrals.length === 0 ? <Empty icon={Users} title="Nenhuma indicação ainda" /> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Indicado</th><th>Afiliado</th><th>Data</th><th>Comissão / desconto</th><th>Comissão gerada</th><th>Situação</th></tr></thead><tbody>
            {referrals.slice(0, 30).map(({ r, clientStatus, leadLost, affName }) => { const st = referralStatus({ clientStatus, leadLost, leadId: r.leadId, clientId: r.clientId }); return (
              <tr key={r.id}>
                <td>{r.clientId ? <Link href={`/clientes/${r.clientId}`} className="font-medium hover:text-brand">{r.name}</Link> : r.leadId ? <Link href="/pipeline" className="font-medium hover:text-brand">{r.name}</Link> : <span className="font-medium">{r.name}</span>}{r.company && <p className="text-xs text-muted">{r.company}</p>}</td>
                <td><Link href={`/afiliados/${r.affiliateId}`} className="hover:text-brand">{affName}</Link></td>
                <td>{fmtDate(r.createdAt)}</td>
                <td className="text-xs">{num(r.commissionPercent)}% · {num(r.discountPercent)}% desc.</td>
                <td className="tabular-nums">{brl(comms.filter((c) => c.referralId === r.id && c.status === "ATIVA").reduce((s, c) => s + num(c.amount), 0))}</td>
                <td><Badge tone={st.tone}>{st.label}</Badge></td>
              </tr>
            ); })}
          </tbody></table></div>
        )}
      </div>

      <div className="card p-4">
        <p className="font-medium flex items-center gap-2 mb-1"><Settings2 size={16} className="text-brand" /> Regras do programa</p>
        <p className="text-xs text-muted mb-4">A comissão é única por indicação: a % sobre o valor do contrato (total menos desconto), gerada quando o cliente indicado faz o primeiro pagamento no Financeiro. Mudanças valem para as próximas comissões.</p>
        {canPay ? (
          <AffForm action={saveProgramSettings} success="Regras salvas." className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-start">
            <Field label="% total para dividir" hint="Comissão + desconto do indicado"><input name="maxPercent" type="number" step="0.5" className="input" defaultValue={settings.maxPercent} /></Field>
            <Field label="Comissão sugerida %"><input name="defaultCommission" type="number" step="0.5" className="input" defaultValue={settings.defaultCommission} /></Field>
            <Field label="Dias para liberar" hint="Carência após o pagamento"><input name="releaseDays" type="number" className="input" defaultValue={settings.releaseDays} /></Field>
            <Field label="Saque mínimo (R$)"><input name="minWithdrawal" type="number" step="0.01" className="input" defaultValue={settings.minWithdrawal} /></Field>
            <label className="flex items-center gap-2 text-sm h-10 lg:mt-6"><input type="checkbox" name="selfSignup" defaultChecked={settings.selfSignup} /> Permitir cadastro pelo portal</label>
            <div className="sm:col-span-2 lg:col-span-5 flex justify-end"><SubmitButton>Salvar regras</SubmitButton></div>
          </AffForm>
        ) : (
          <p className="text-sm">{settings.maxPercent}% para dividir · comissão sugerida {settings.defaultCommission}% · libera em {settings.releaseDays} dias · saque mínimo {brl(settings.minWithdrawal)}</p>
        )}
      </div>
    </div>
  );
}

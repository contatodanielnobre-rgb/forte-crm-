import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, Pencil } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { Badge, Field, SubmitButton } from "@/components/ui";
import { ModalButton } from "@/components/modal-button";
import { AffForm, AffButton } from "@/components/affiliates/forms";
import { fmtDate, fmtDateTime, num } from "@/lib/format";
import { getPanelData } from "@/lib/affiliates/core";
import { appOrigin } from "@/lib/affiliates/origin";
import { AffiliatePanel } from "@/components/affiliates/panel";
import { removeReferral, setAffiliateStatus, updateAffiliate, updateAffiliateBank } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Afiliado" };

export default async function AffiliateAdminView({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("affiliates.view");
  const { id } = await params;
  const data = await getPanelData(id);
  if (!data) notFound();
  const a = data.affiliate;
  const refs = await db.select({ id: t.affiliateReferrals.id, name: t.affiliateReferrals.name, leadId: t.affiliateReferrals.leadId, clientId: t.affiliateReferrals.clientId, createdAt: t.affiliateReferrals.createdAt }).from(t.affiliateReferrals).where(eq(t.affiliateReferrals.affiliateId, id));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/afiliados" className="btn-ghost btn-sm"><ArrowLeft size={14} /> Afiliados</Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={a.status === "ATIVO" ? "green" : a.status === "PENDENTE" ? "amber" : "red"}>{a.status === "ATIVO" ? "Ativo" : a.status === "PENDENTE" ? "Aguardando aprovação" : "Bloqueado"}</Badge>
          <span className="text-xs text-muted">Último acesso: {a.lastLoginAt ? fmtDateTime(a.lastLoginAt) : "nunca"}</span>
          {a.status !== "ATIVO" && <AffButton action={setAffiliateStatus.bind(null, a.id, "ATIVO")} className="btn-primary btn-sm" success="Afiliado ativado.">{a.status === "PENDENTE" ? "Aprovar" : "Desbloquear"}</AffButton>}
          {a.status === "ATIVO" && <AffButton action={setAffiliateStatus.bind(null, a.id, "BLOQUEADO")} className="btn-danger btn-sm" confirm="Bloquear este afiliado? Ele perde o acesso ao portal e os links param de funcionar." success="Afiliado bloqueado.">Bloquear</AffButton>}
          <ModalButton label="Editar" title={`Editar ${a.name}`} className="btn-secondary btn-sm" icon={<Pencil size={14} />}>
            <AffForm action={updateAffiliate.bind(null, a.id)} success="Afiliado atualizado." className="space-y-3">
              <Field label="Nome"><input name="name" className="input" defaultValue={a.name} required /></Field>
              <div className="grid grid-cols-2 gap-3"><Field label="WhatsApp"><input name="phone" className="input" defaultValue={a.phone ?? ""} /></Field><Field label="CPF/CNPJ"><input name="document" className="input" defaultValue={a.document ?? ""} /></Field></div>
              <Field label="% total para dividir" hint={`Vazio = padrão do programa (${data.settings.maxPercent}%).`}><input name="maxPercent" type="number" step="0.5" min={0} max={100} className="input" defaultValue={a.maxPercent !== null ? num(a.maxPercent) : ""} /></Field>
              <Field label="Observações internas"><textarea name="notes" className="input" rows={2} defaultValue={a.notes ?? ""} /></Field>
              <Field label="Nova senha (opcional)" hint="Preencha só se o afiliado esqueceu a senha."><input name="newPassword" className="input" autoComplete="new-password" /></Field>
              <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
            </AffForm>
          </ModalButton>
        </div>
      </div>
      <p className="text-xs text-muted -mt-2">Você está vendo o painel exatamente como o afiliado vê (somente leitura — você pode corrigir os dados bancários).</p>
      <AffiliatePanel data={data} origin={await appOrigin()} mode="admin" adminBankAction={updateAffiliateBank.bind(null, a.id)} />
      {refs.length > 0 && (
        <div className="card overflow-hidden">
          <p className="p-4 border-b border-line font-medium">Indicações ligadas a este afiliado</p>
          <table className="table"><thead><tr><th>Indicado</th><th>Desde</th><th>No CRM</th><th /></tr></thead><tbody>
            {refs.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{r.name}</td><td>{fmtDate(r.createdAt)}</td>
                <td>{r.clientId ? <Link href={`/clientes/${r.clientId}`} className="text-brand">Ver cliente</Link> : r.leadId ? <Link href="/pipeline" className="text-brand">Ver no pipeline</Link> : "—"}</td>
                <td className="text-right"><AffButton action={removeReferral.bind(null, r.id)} className="btn-ghost btn-sm" confirm="Desligar esta indicação do afiliado?" success="Indicação desligada.">Desligar</AffButton></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </div>
  );
}

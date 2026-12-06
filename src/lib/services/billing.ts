import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { differenceInCalendarDays, format } from "date-fns";
import { db, t } from "@/db";
import { getSetting } from "@/lib/bootstrap";
import { setSetting } from "@/lib/chat/settings-store";
import { notify } from "@/lib/notify";
import { brl } from "@/lib/format";
import { cloudConfigured, cloudSend } from "@/lib/chat/cloud-api";
import { recalcInstallmentStatuses } from "@/lib/services/finance";
import { pixCopiaECola } from "@/lib/services/pix";
import { portalPath } from "@/lib/portal";
import { publicBase } from "@/lib/approvals/shared";

/** Cobrança automática: lembretes 3 dias antes, no dia, 1 e 7 dias depois do vencimento.
 *  Com WhatsApp oficial + template aprovado configurados, a mensagem vai direto para o cliente.
 *  Sem isso, o responsável recebe um aviso para cobrar com um clique (mensagem pronta no WhatsApp). */

export type BillingSettings = { enabled: boolean; pixKey: string; pixName: string; pixCity: string; template: string; templateLang: string };
const KEY = "billing";
const DEFAULTS: BillingSettings = { enabled: true, pixKey: "", pixName: "Forte Company", pixCity: "Fortaleza", template: "", templateLang: "pt_BR" };

export async function getBillingSettings(): Promise<BillingSettings> {
  const s = { ...DEFAULTS, ...(await getSetting<Partial<BillingSettings>>(KEY, {})) };
  if (!s.pixKey) { // usa a chave Pix cadastrada em Configurações → Senha e dados bancários
    const bank = await getSetting<{ pixKey?: string | null; holderName?: string | null }>("bank", {});
    if (bank.pixKey) return { ...s, pixKey: bank.pixKey, pixName: s.pixName === DEFAULTS.pixName && bank.holderName ? bank.holderName.slice(0, 25) : s.pixName };
  }
  return s;
}
export async function saveBillingSettings(patch: Partial<BillingSettings>) {
  await setSetting(KEY, { ...(await getBillingSettings()), ...patch });
}

export function pixForInstallment(s: BillingSettings, i: { id: string; amount: string | number | null }) {
  if (!s.pixKey) return null;
  return pixCopiaECola({ key: s.pixKey, name: s.pixName, city: s.pixCity, amount: Number(i.amount ?? 0), txid: i.id });
}

type Stage = "antes3" | "hoje" | "atraso1" | "atraso7";
function stageOf(daysToDue: number): Stage | null {
  if (daysToDue === 3) return "antes3";
  if (daysToDue === 0) return "hoje";
  if (daysToDue === -1) return "atraso1";
  if (daysToDue === -7) return "atraso7";
  return null;
}
const WHEN: Record<Stage, string> = { antes3: "vence em 3 dias", hoje: "vence hoje", atraso1: "venceu ontem", atraso7: "está em atraso há 7 dias" };

/** Mensagem pronta para o WhatsApp (usada no botão "Cobrar" e no aviso ao responsável). */
export function billingMessage(o: { clientName: string; label: string; amount: string | number | null; dueDate: Date; when?: string; portalUrl?: string | null; pix?: string | null }) {
  const first = o.clientName.split(" ")[0];
  const when = o.when ?? (differenceInCalendarDays(o.dueDate, new Date()) < 0 ? "está em aberto" : `vence em ${format(o.dueDate, "dd/MM")}`);
  return [
    `Olá, ${first}! Tudo bem? Passando para lembrar que a ${o.label} de ${brl(o.amount)} ${when} (vencimento ${format(o.dueDate, "dd/MM/yyyy")}).`,
    o.pix ? `\nPara pagar via Pix, copie o código abaixo e cole no app do seu banco (opção "Pix copia e cola"):\n${o.pix}` : null,
    o.portalUrl ? `\nVocê também acompanha suas parcelas no seu portal: ${o.portalUrl}` : null,
    `\nSe já pagou, pode desconsiderar e, se puder, nos envie o comprovante. Obrigado!`,
  ].filter(Boolean).join("\n");
}

export const installmentLabel = (i: { number: number; description: string | null }) => i.description || (i.number === 0 ? "entrada" : `parcela ${i.number}`);
export const waDigits = (phone: string | null | undefined) => { const d = (phone ?? "").replace(/\D/g, ""); return d.length >= 10 ? (d.startsWith("55") && d.length >= 12 ? d : `55${d}`) : null; };

export async function runBillingReminders(): Promise<{ whatsapp: number; avisos: number; erros: number } | { skipped: string }> {
  const s = await getBillingSettings();
  if (!s.enabled) return { skipped: "Cobrança automática desligada." };
  await recalcInstallmentStatuses();
  const rows = await db.select({ i: t.installments, c: t.clients }).from(t.installments)
    .innerJoin(t.clients, eq(t.clients.id, t.installments.clientId))
    .where(and(inArray(t.installments.status, ["PENDENTE", "PARCIAL", "ATRASADO"]), inArray(t.clients.status, ["ONBOARDING", "ATIVO", "PAUSADO"]), eq(t.clients.isDemo, false)));
  const now = new Date();
  const base = publicBase();
  const canSend = cloudConfigured() && !!s.template;
  const res = { whatsapp: 0, avisos: 0, erros: 0 };
  for (const { i, c } of rows) {
    const stage = stageOf(differenceInCalendarDays(i.dueDate, now));
    if (!stage) continue;
    const phone = waDigits(c.whatsapp ?? c.phone);
    const channel = canSend && phone ? "whatsapp" : "aviso";
    const ins = await db.execute(sql`insert into billing_reminders (installment_id, stage, channel) values (${i.id}, ${stage}, ${channel}) on conflict do nothing returning installment_id`);
    if (!ins.length) continue;
    const label = installmentLabel(i);
    const portalUrl = c.portalToken && base ? `${base}${portalPath(c.portalToken)}` : null;
    if (channel === "whatsapp") {
      try {
        // Template sugerido (categoria Utilidade): "Olá, {{1}}! A {{2}} de {{3}} {{4}}. Pague pelo Pix ou veja suas parcelas em: {{5}}"
        await cloudSend(phone!, { kind: "template", name: s.template, language: s.templateLang || "pt_BR", params: [c.name.split(" ")[0], label, brl(i.amount), `${WHEN[stage]} (${format(i.dueDate, "dd/MM")})`, portalUrl ?? "fale com a Forte Company"] });
        await db.insert(t.interactions).values({ clientId: c.id, type: "whatsapp", content: `Lembrete automático de cobrança enviado: ${label} de ${brl(i.amount)} ${WHEN[stage]}.` });
        res.whatsapp++;
        continue;
      } catch (e) {
        res.erros++;
        await db.execute(sql`update billing_reminders set channel = 'aviso' where installment_id = ${i.id} and stage = ${stage}`);
        await db.insert(t.interactions).values({ clientId: c.id, type: "sistema", content: `Falha ao enviar lembrete de cobrança pelo WhatsApp: ${(e as Error).message}` });
      }
    }
    // sem WhatsApp configurado (ou falhou): avisa o responsável e gestores para cobrar com um clique
    const managers = await db.select({ id: t.users.id }).from(t.users).where(and(inArray(t.users.role, ["ADMIN", "GESTOR"]), eq(t.users.active, true)));
    await notify([c.ownerId, ...managers.map((m) => m.id)], `Cobrar ${c.name}`, `A ${label} de ${brl(i.amount)} ${WHEN[stage]}. Abra o Financeiro do cliente e clique em "Cobrar".`, `/clientes/${c.id}?aba=financeiro`, stage.startsWith("atraso") ? "danger" : "warning");
    res.avisos++;
  }
  return res;
}

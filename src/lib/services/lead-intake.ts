import "server-only";
import { emitFlow } from "@/lib/os/hooks";
import { and, asc, eq, gte, or, sql } from "drizzle-orm";
import { subDays } from "date-fns";
import { db, t } from "@/db";
import { createId } from "@/lib/id";
import { getSetting } from "@/lib/bootstrap";
import { setSetting } from "@/lib/chat/settings-store";
import { notify, notifyManagers } from "@/lib/notify";
import { parseAttribution, type Attribution } from "@/lib/ads/attribution";
import { saveAttribution } from "@/lib/ads/attribution-db";

/** Entrada automática de leads: formulário do site, página /contato e Meta Ads (via Make, Zapier ou n8n) caem direto no Pipeline. */

export type IntakeSettings = { key: string; distribute: boolean; cursor: number };
const KEY = "leadIntake";

export async function getIntakeSettings(): Promise<IntakeSettings> {
  const s = await getSetting<Partial<IntakeSettings>>(KEY, {});
  if (s.key) return { key: s.key, distribute: s.distribute ?? true, cursor: s.cursor ?? 0 };
  const fresh = { key: createId(32), distribute: true, cursor: 0 };
  await setSetting(KEY, fresh);
  return fresh;
}
export async function saveIntakeSettings(patch: Partial<IntakeSettings>) {
  await setSetting(KEY, { ...(await getIntakeSettings()), ...patch });
}

export type IntakeInput = { name: string; phone?: string | null; email?: string | null; company?: string | null; message?: string | null; source?: string | null; campaign?: string | null; extra?: Record<string, string>; attribution?: Attribution | null };

const clean = (v: unknown, max = 300) => { const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : ""; return s ? s.slice(0, max) : null; };

/** Lê os nomes de campo mais comuns (português, inglês, Meta Lead Ads "field_data", Zapier/Make). */
export function normalizeIntake(raw: Record<string, unknown>): IntakeInput {
  const flat: Record<string, string> = {};
  const put = (k: string, v: unknown) => { const c = clean(Array.isArray(v) ? v[0] : v, 2000); if (c) flat[k.toLowerCase().trim()] = c; };
  for (const [k, v] of Object.entries(raw)) if (k !== "field_data") put(k, v);
  if (Array.isArray(raw.field_data)) for (const f of raw.field_data as { name?: string; values?: unknown[] }[]) if (f?.name) put(f.name, f.values);
  const pick = (...keys: string[]) => { for (const k of keys) if (flat[k]) return flat[k]; return null; };
  const first = pick("first_name", "primeiro_nome"), last = pick("last_name", "sobrenome");
  const name = pick("name", "nome", "full_name", "nome_completo", "fullname") ?? ([first, last].filter(Boolean).join(" ") || null);
  const used = new Set(["name", "nome", "full_name", "nome_completo", "fullname", "first_name", "last_name", "primeiro_nome", "sobrenome", "phone", "telefone", "whatsapp", "phone_number", "celular", "email", "e-mail", "company", "empresa", "company_name", "message", "mensagem", "observacao", "source", "origem", "campaign", "campanha", "utm_campaign", "chave", "key", "website", "redirect",
    // atribuição: vai para colunas próprias do lead, não para as observações
    "utm_source", "utm_medium", "utm_content", "utm_term", "utm_id", "fbclid", "gclid", "gbraid", "wbraid", "ttclid", "li_fat_id", "campaign_id", "campanha_id", "campaign_name", "adset_id", "adset_name", "ad_group_id", "adgroup_id", "ad_id", "anuncio_id", "ad_name", "leadgen_id", "form_id"]);
  const extra = Object.fromEntries(Object.entries(flat).filter(([k]) => !used.has(k)).slice(0, 20));
  return {
    name: clean(name, 120) ?? "",
    phone: clean(pick("phone", "telefone", "whatsapp", "phone_number", "celular"), 40),
    email: clean(pick("email", "e-mail"), 200)?.toLowerCase() ?? null,
    company: clean(pick("company", "empresa", "company_name"), 160),
    message: clean(pick("message", "mensagem", "observacao"), 1500),
    source: clean(pick("source", "origem"), 60),
    campaign: clean(pick("campaign", "campanha", "utm_campaign"), 160),
    extra,
    attribution: parseAttribution(flat),
  };
}

async function nextOwner(s: IntakeSettings): Promise<string | null> {
  if (!s.distribute) return null;
  const sellers = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.role, "COMERCIAL"), eq(t.users.active, true), eq(t.users.isDemo, false))).orderBy(asc(t.users.createdAt));
  if (!sellers.length) return null;
  const owner = sellers[s.cursor % sellers.length].id;
  await saveIntakeSettings({ cursor: (s.cursor + 1) % 100000 });
  return owner;
}

/** silent: não avisa lead a lead (importação em lote, ex.: Phantombuster, que manda um aviso-resumo no fim). */
export async function intakeLead(input: IntakeInput, opts: { silent?: boolean } = {}): Promise<{ leadId: string; duplicated: boolean }> {
  if (!input.name || input.name.length < 2) throw new Error("Informe o nome.");
  const digits = (input.phone ?? "").replace(/\D/g, "");
  if (digits.length < 10 && !input.email) throw new Error("Informe um WhatsApp com DDD ou um e-mail.");
  const sourceName = input.source || "Site";
  const details = [
    input.campaign ? `Campanha: ${input.campaign}` : null,
    input.message ? `Mensagem: ${input.message}` : null,
    ...Object.entries(input.extra ?? {}).map(([k, v]) => `${k}: ${v}`),
  ].filter(Boolean).join("\n");

  // mesmo contato nos últimos 30 dias: não duplica, só registra o novo contato e avisa o responsável
  const same = await db.select({ id: t.leads.id, ownerId: t.leads.ownerId, name: t.leads.name }).from(t.leads).where(and(
    eq(t.leads.archived, false), gte(t.leads.enteredAt, subDays(new Date(), 30)),
    or(digits.length >= 10 ? sql`right(regexp_replace(coalesce(${t.leads.phone}, ''), '\\D', '', 'g'), 10) = ${digits.slice(-10)}` : sql`false`, input.email ? eq(sql`lower(${t.leads.email})`, input.email) : sql`false`),
  )).limit(1);
  if (same.length) {
    const l = same[0];
    await db.insert(t.interactions).values({ leadId: l.id, type: "sistema", content: `Fez novo contato pelo ${sourceName}.${details ? `\n${details}` : ""}` });
    await db.update(t.leads).set({ nextActivityAt: new Date() }).where(eq(t.leads.id, l.id));
    await saveAttribution(l.id, input.attribution ?? null);
    if (opts.silent) { /* aviso-resumo fica com quem chamou */ }
    else if (l.ownerId) await notify([l.ownerId], "Lead voltou a entrar em contato", `${l.name} · ${sourceName}`, "/pipeline", "info");
    else await notifyManagers("Lead voltou a entrar em contato", `${l.name} · ${sourceName}`, "/pipeline", "info");
    return { leadId: l.id, duplicated: true };
  }

  const [stage] = await db.select().from(t.pipelineStages).where(eq(t.pipelineStages.isDefault, true)).limit(1);
  const st = stage ?? (await db.select().from(t.pipelineStages).where(and(eq(t.pipelineStages.isWon, false), eq(t.pipelineStages.isLost, false))).orderBy(asc(t.pipelineStages.order)).limit(1))[0];
  if (!st) throw new Error("O CRM ainda não está configurado para receber leads.");
  let [source] = await db.select().from(t.leadSources).where(eq(t.leadSources.name, sourceName));
  if (!source) [source] = await db.insert(t.leadSources).values({ name: sourceName }).onConflictDoNothing().returning();
  if (!source) [source] = await db.select().from(t.leadSources).where(eq(t.leadSources.name, sourceName));

  const settings = await getIntakeSettings();
  const ownerId = await nextOwner(settings);
  const [lead] = await db.insert(t.leads).values({
    name: input.name, phone: input.phone ?? null, email: input.email ?? null, company: input.company ?? null,
    notes: details || null, stageId: st.id, sourceId: source?.id ?? null, ownerId, nextActivityAt: new Date(),
  }).returning();
  await db.insert(t.interactions).values({ leadId: lead.id, type: "sistema", content: `Lead entrou automaticamente pelo ${sourceName}.` });
  await saveAttribution(lead.id, input.attribution ?? null);
  const title = `Novo lead: ${lead.name}`;
  const body = `${sourceName}${input.campaign ? ` · ${input.campaign}` : ""}${input.phone ? ` · ${input.phone}` : ""}. Entre em contato agora.`;
  if (opts.silent) return { leadId: lead.id, duplicated: false };
  if (ownerId) await notify([ownerId], title, body, "/pipeline", "success");
  await notifyManagers(title, body + (ownerId ? "" : " Ainda sem responsável."), "/pipeline", "success");
  await emitFlow({ type: "lead.criado", leadId: lead.id });
  return { leadId: lead.id, duplicated: false };
}

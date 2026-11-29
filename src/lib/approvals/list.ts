/* Lista de aprovações com os filtros da tela (cliente, artes ou vídeo, data de envio). Usada na tela de
   Aprovações e na ficha do cliente. */
import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db, t } from "@/db";
import { materialOf, type Material } from "./shared";

export interface ApprovalFilters {
  /** "id:<cliente do CRM>" ou "nome:<nome digitado>" */
  cliente?: string;
  tipo?: string;
  periodo?: string;
  de?: string;
  ate?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// o horário da operação é o de Fortaleza (sem horário de verão)
const dayStart = (d: string) => new Date(`${d}T00:00:00-03:00`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999-03:00`);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());

/** o período escolhido, em datas (aaaa-mm-dd), para mostrar e para filtrar */
export function periodRange(f: ApprovalFilters): { from: string | null; to: string | null } {
  const now = today();
  if (f.periodo === "7" || f.periodo === "30") {
    const from = new Date(dayStart(now).getTime() - (Number(f.periodo) - 1) * 86_400_000);
    return { from: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(from), to: now };
  }
  if (f.periodo === "mes") return { from: `${now.slice(0, 7)}-01`, to: now };
  return { from: f.de && DATE_RE.test(f.de) ? f.de : null, to: f.ate && DATE_RE.test(f.ate) ? f.ate : null };
}

const hasKind = (kind: "IMAGEM" | "VIDEO") =>
  sql`exists (select 1 from ${t.approvalSlides} where ${t.approvalSlides.approvalId} = ${t.approvals.id} and ${t.approvalSlides.kind} = ${kind})`;

export function filterWhere(f: ApprovalFilters): SQL | undefined {
  const where: SQL[] = [];
  if (f.cliente?.startsWith("id:")) where.push(eq(t.approvals.clientId, f.cliente.slice(3)));
  else if (f.cliente?.startsWith("nome:")) where.push(and(isNull(t.approvals.clientId), eq(t.approvals.clientName, f.cliente.slice(5)))!);
  if (f.tipo === "video") where.push(hasKind("VIDEO"));
  if (f.tipo === "artes") where.push(hasKind("IMAGEM"));
  const { from, to } = periodRange(f);
  if (from) where.push(gte(t.approvals.createdAt, dayStart(from)));
  if (to) where.push(lte(t.approvals.createdAt, dayEnd(to)));
  return where.length ? and(...where) : undefined;
}

export async function listApprovals(f: ApprovalFilters, limit = 300) {
  const rows = await db.select().from(t.approvals).where(filterWhere(f)).orderBy(desc(t.approvals.createdAt)).limit(limit);
  const kinds = rows.length
    ? await db.select({ approvalId: t.approvalSlides.approvalId, kind: t.approvalSlides.kind, n: sql<number>`count(*)::int` })
      .from(t.approvalSlides).where(inArray(t.approvalSlides.approvalId, rows.map((r) => r.id)))
      .groupBy(t.approvalSlides.approvalId, t.approvalSlides.kind)
    : [];
  return rows.map((a) => {
    const mine = kinds.filter((k) => k.approvalId === a.id);
    const material: Material = materialOf(mine.map((k) => k.kind));
    return { ...a, material, arts: mine.find((k) => k.kind !== "VIDEO")?.n ?? 0, videos: mine.find((k) => k.kind === "VIDEO")?.n ?? 0 };
  });
}

/** clientes que já receberam algum envio (os do CRM e os digitados à mão) */
export async function approvalClients() {
  const rows = await db.select({ clientId: t.approvals.clientId, clientName: t.approvals.clientName, company: t.clients.company, name: t.clients.name })
    .from(t.approvals).leftJoin(t.clients, eq(t.clients.id, t.approvals.clientId))
    .groupBy(t.approvals.clientId, t.approvals.clientName, t.clients.company, t.clients.name);
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.clientId) out.set(`id:${r.clientId}`, r.company || r.name || r.clientName);
    else out.set(`nome:${r.clientName}`, r.clientName);
  }
  return [...out.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

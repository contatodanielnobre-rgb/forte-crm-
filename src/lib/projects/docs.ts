/**
 * Pastas .MD dos projetos (clientes): cria a estrutura padrão, salva edições com versionamento
 * e monta os arquivos que vão para a pasta local e para o Google Drive.
 * Recebe o `db` por parâmetro para rodar igual em produção e nos testes (PGlite).
 */
import { and, asc, desc, eq, sql, type ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import { FOLDER_BY_KEY, PROJECT_FOLDERS, isFolderKey, projectDirName, type ProjectFile, type ProjectFolderKey } from "./structure";

export type ProjectsDb = PgDatabase<PgQueryResultHKT, typeof s, ExtractTablesWithRelations<typeof s>>;

export const README = "README.md";
export const HISTORY = "historico.md";
const HISTORY_HEAD = "# Histórico de versões\n\n| Data | Pasta | Documento | Versão | Quem |\n|---|---|---|---|---|\n";
const TZ = "America/Fortaleza";
const dt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
const day = (d: Date | null | undefined) => (d ? d.toLocaleDateString("pt-BR", { timeZone: TZ }) : "—");
const brl = (v: string | number | null | undefined) => Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const cell = (v: unknown) => String(v ?? "").replace(/\|/g, "/").replace(/\r?\n/g, " ").trim() || "—";

/** Cria as 8 subpastas (README.md de cada uma) do cliente, sem sobrescrever o que já existe. Idempotente. */
export async function ensureProjectStructure(d: ProjectsDb, clientId: string) {
  const c = await d.query.clients.findFirst({ where: eq(s.clients.id, clientId), columns: { id: true, name: true, company: true, segment: true, service: true, createdAt: true } });
  if (!c) throw new Error("Cliente não encontrado.");
  await d.insert(s.projectDocs).values(PROJECT_FOLDERS.map((f) => ({ clientId, folder: f.key, name: README, content: f.template(c) }))).onConflictDoNothing();
  return listProjectDocs(d, clientId);
}

export async function listProjectDocs(d: ProjectsDb, clientId: string) {
  const rows = await d.select().from(s.projectDocs).where(eq(s.projectDocs.clientId, clientId)).orderBy(asc(s.projectDocs.folder), asc(s.projectDocs.name));
  const order = new Map(PROJECT_FOLDERS.map((f, i) => [f.key as string, i]));
  return rows.sort((a, b) => (order.get(a.folder) ?? 99) - (order.get(b.folder) ?? 99) || (a.name === README ? -1 : b.name === README ? 1 : a.name.localeCompare(b.name)));
}

/** Nome de arquivo .md seguro (sem pastas). */
export function safeDocName(name: string) {
  const base = name.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80) || "documento";
  return /\.md$/i.test(base) ? base : `${base}.md`;
}

/** Salva (ou cria) um documento e registra a mudança em versionamento/historico.md. */
export async function saveProjectDoc(d: ProjectsDb, p: { clientId: string; folder: string; name?: string; content: string; userId?: string | null; userName?: string }) {
  if (!isFolderKey(p.folder)) throw new Error("Pasta inválida.");
  const name = safeDocName(p.name || README);
  if (p.folder === "versionamento" && name === HISTORY) throw new Error("O histórico é preenchido automaticamente.");
  const content = p.content.replace(/\r\n/g, "\n").slice(0, 200_000);
  const existing = await d.query.projectDocs.findFirst({ where: and(eq(s.projectDocs.clientId, p.clientId), eq(s.projectDocs.folder, p.folder), eq(s.projectDocs.name, name)) });
  if (existing && existing.content === content) return existing;
  const [doc] = existing
    ? await d.update(s.projectDocs).set({ content, version: sql`${s.projectDocs.version} + 1`, updatedBy: p.userId ?? null, updatedAt: new Date() }).where(eq(s.projectDocs.id, existing.id)).returning()
    : await d.insert(s.projectDocs).values({ clientId: p.clientId, folder: p.folder, name, content, updatedBy: p.userId ?? null }).returning();
  await appendHistory(d, p.clientId, `| ${dt(new Date())} | ${FOLDER_BY_KEY[p.folder].dir} | ${cell(name)} | ${doc.version} | ${cell(p.userName ?? "CRM")} |`);
  return doc;
}

async function appendHistory(d: ProjectsDb, clientId: string, line: string) {
  const h = await d.query.projectDocs.findFirst({ where: and(eq(s.projectDocs.clientId, clientId), eq(s.projectDocs.folder, "versionamento"), eq(s.projectDocs.name, HISTORY)) });
  if (h) await d.update(s.projectDocs).set({ content: `${h.content.replace(/\n*$/, "\n")}${line}\n`, version: sql`${s.projectDocs.version} + 1`, updatedAt: new Date() }).where(eq(s.projectDocs.id, h.id));
  else await d.insert(s.projectDocs).values({ clientId, folder: "versionamento", name: HISTORY, content: `${HISTORY_HEAD}${line}\n` });
}

export async function deleteProjectDoc(d: ProjectsDb, p: { clientId: string; folder: ProjectFolderKey; name: string; userName?: string }) {
  if (p.name === README) throw new Error("O README.md da pasta não pode ser excluído.");
  if (p.folder === "versionamento" && p.name === HISTORY) throw new Error("O histórico não pode ser excluído.");
  await d.delete(s.projectDocs).where(and(eq(s.projectDocs.clientId, p.clientId), eq(s.projectDocs.folder, p.folder), eq(s.projectDocs.name, p.name)));
  await appendHistory(d, p.clientId, `| ${dt(new Date())} | ${FOLDER_BY_KEY[p.folder].dir} | ${cell(p.name)} (excluído) | — | ${cell(p.userName ?? "CRM")} |`);
}

// ───────── Arquivos gerados a partir do CRM ─────────
const STATUS: Record<string, string> = { ONBOARDING: "Onboarding", ATIVO: "Ativo", PAUSADO: "Pausado", ENCERRADO: "Encerrado", PENDENTE: "Pendente", EM_ANDAMENTO: "Em andamento", CONCLUIDO: "Concluído", ENVIADO: "Enviado", ASSINADO: "Assinado", CANCELADO: "Cancelado", AGENDADO: "Agendado", REALIZADO: "Realizado", NAO_COMPARECEU: "Não compareceu" };

async function crmData(d: ProjectsDb, clientId: string) {
  return d.query.clients.findFirst({
    where: eq(s.clients.id, clientId),
    with: {
      owner: { columns: { name: true } }, contract: true,
      journeySteps: { orderBy: [asc(s.journeySteps.order)] },
      appointments: { orderBy: [desc(s.appointments.startAt)], limit: 100, with: { type: { columns: { name: true } } } },
    },
  });
}
type CrmData = NonNullable<Awaited<ReturnType<typeof crmData>>>;

function dossieFile(c: CrmData) {
  const k = c.contract;
  return `# Dados do CRM — ${c.name}

_Gerado automaticamente pelo FORTE CRM em ${dt(new Date())}. Não edite aqui: altere no CRM._

## Identificação
- **Cliente:** ${c.name}
- **Empresa:** ${c.company ?? "—"}
- **CNPJ:** ${c.cnpj ?? "—"}
- **Segmento:** ${c.segment ?? "—"}
- **Serviço contratado:** ${c.service ?? "—"}
- **WhatsApp:** ${c.whatsapp ?? "—"}
- **Telefone:** ${c.phone ?? "—"}
- **E-mail:** ${c.email ?? "—"}
- **Endereço:** ${c.address ?? "—"}
- **Responsável na Forte:** ${c.owner?.name ?? "—"}
- **Situação:** ${STATUS[c.status] ?? c.status}
- **Fechado em:** ${day(c.closedAt)}

## Contrato
- **Valor do contrato:** ${brl(c.contractValue)}
${k ? `- **Status:** ${STATUS[k.status] ?? k.status}
- **Parcelas:** ${k.installments}
- **Forma de pagamento:** ${k.paymentMethod ?? "—"}
- **Início:** ${day(k.startDate)}
- **Fim:** ${day(k.endDate)}
- **Assinado em:** ${day(k.signedAt)}` : "- Sem contrato cadastrado."}

## Jornada
| Etapa | Status | Prazo | Concluída em |
|---|---|---|---|
${c.journeySteps.map((j) => `| ${j.key} | ${STATUS[j.status] ?? j.status} | ${day(j.dueAt)} | ${day(j.completedAt)} |`).join("\n") || "| — | — | — | — |"}

## Observações
${c.notes?.trim() || "—"}
`;
}

function agendaFile(c: CrmData) {
  return `# Compromissos — ${c.name}

_Gerado automaticamente pelo FORTE CRM em ${dt(new Date())}. Os últimos 100 compromissos, do mais recente ao mais antigo._

| Data | Compromisso | Tipo | Status | Link |
|---|---|---|---|---|
${c.appointments.map((a) => `| ${dt(a.startAt)} | ${cell(a.title)} | ${cell(a.type?.name)} | ${STATUS[a.status] ?? a.status} | ${cell(a.link)} |`).join("\n") || "| — | Nenhum compromisso registrado | — | — | — |"}
`;
}

function claudeFile(c: CrmData, personality: string) {
  return `# CLAUDE.md — ${c.name}

_Gerado pelo FORTE CRM em ${dt(new Date())}. A personalidade abaixo é a configurada em Configurações → Personalidade do Claude._

${personality}

## Projeto
- **Cliente:** ${c.name}${c.company ? ` (${c.company})` : ""}
- **Segmento:** ${c.segment ?? "—"}
- **Serviço:** ${c.service ?? "—"}

## Pastas deste projeto
${PROJECT_FOLDERS.map((f) => `- \`${f.dir}/\` — ${f.description}`).join("\n")}

Leia \`dossiê/dados-do-crm.md\` antes de começar qualquer tarefa deste cliente.
`;
}

/** Todos os arquivos de um projeto, com caminhos relativos à pasta do projeto. Cria a estrutura se ainda não existir. */
export async function buildProjectFiles(d: ProjectsDb, clientId: string, personality: string): Promise<{ name: string; files: ProjectFile[] }> {
  const docs = await ensureProjectStructure(d, clientId);
  const c = await crmData(d, clientId);
  if (!c) throw new Error("Cliente não encontrado.");
  const files: ProjectFile[] = docs.map((x) => ({ path: `${FOLDER_BY_KEY[x.folder as ProjectFolderKey]?.dir ?? x.folder}/${x.name}`, content: x.content }));
  files.push({ path: `${FOLDER_BY_KEY.dossie.dir}/dados-do-crm.md`, content: dossieFile(c) });
  files.push({ path: `${FOLDER_BY_KEY.agenda.dir}/compromissos.md`, content: agendaFile(c) });
  files.push({ path: "CLAUDE.md", content: claudeFile(c, personality) });
  return { name: c.name, files };
}

/** Todos os projetos (clientes reais, sem demo), cada um na sua pasta, mais um índice na raiz. */
export async function buildAllProjectFiles(d: ProjectsDb, personality: string, opts: { clientIds?: string[] } = {}) {
  const clients = await d.select({ id: s.clients.id, name: s.clients.name, status: s.clients.status }).from(s.clients).where(eq(s.clients.isDemo, false)).orderBy(asc(s.clients.name));
  const pick = opts.clientIds ? clients.filter((c) => opts.clientIds!.includes(c.id)) : clients;
  const count = new Map<string, number>();
  for (const c of clients) count.set(projectDirName(c), (count.get(projectDirName(c)) ?? 0) + 1);
  const projects: { clientId: string; dir: string; files: ProjectFile[] }[] = [];
  for (const c of pick) {
    const dir = projectDirName(c, (count.get(projectDirName(c)) ?? 0) > 1);
    const { files } = await buildProjectFiles(d, c.id, personality);
    projects.push({ clientId: c.id, dir, files });
  }
  const index = `# Forte Company — projetos\n\n_Gerado pelo FORTE CRM em ${dt(new Date())}._\n\n| Projeto | Situação | Pasta |\n|---|---|---|\n${pick.map((c) => `| ${cell(c.name)} | ${STATUS[c.status] ?? c.status} | \`${projects.find((p) => p.clientId === c.id)?.dir}/\` |`).join("\n")}\n`;
  return { projects, index };
}

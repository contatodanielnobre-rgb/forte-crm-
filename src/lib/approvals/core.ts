/* Aprovação de carrosséis: o que o cliente pode fazer pelo link e os avisos para a equipe.
   Quem tem o link (a parte secreta) vê e responde; nada aqui depende de login. */
import "server-only";
import { and, asc, desc, eq, inArray, like, sql } from "drizzle-orm";
import { db, t } from "@/db";
import { COMMENT_MAX, commentProblem, slideLabel, type ApprovalStatus, type Decision, type PublicApproval } from "./shared";

export type Approval = typeof t.approvals.$inferSelect;
export type Slide = typeof t.approvalSlides.$inferSelect;

/** erro que pode ser mostrado a quem está usando */
export class ApprovalError extends Error { constructor(message: string, public status = 400) { super(message); } }

export const TOKEN_RE = /^[a-z0-9]{24,40}$/;

export async function slidesOf(approvalId: string) {
  return db.select().from(t.approvalSlides).where(eq(t.approvalSlides.approvalId, approvalId)).orderBy(asc(t.approvalSlides.carousel), asc(t.approvalSlides.position));
}

export async function findByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [a] = await db.select().from(t.approvals).where(eq(t.approvals.token, token));
  if (!a || a.status === "ENCERRADO") return null;
  return a;
}

export const isExpired = (a: Approval) => a.status === "AGUARDANDO" && a.expiresAt.getTime() < Date.now();

/** o que o navegador do cliente recebe: sem caminhos de arquivo nem dados internos */
export async function publicView(a: Approval, slides: Slide[]): Promise<PublicApproval> {
  const old = a.round > 1 ? await db.select().from(t.approvalSlideVersions).where(eq(t.approvalSlideVersions.approvalId, a.id)).orderBy(desc(t.approvalSlideVersions.archivedAt)) : [];
  const back = (s: Slide) => a.round > 1 && s.changedRound === a.round;
  const version = (s: Slide) => old.find((v) => v.slideId === s.id && v.round === a.round - 1);
  // só vira "reaprovação" se alguma arte foi de fato trocada
  const again = slides.some((s) => back(s) && version(s));
  return {
    title: a.title, clientName: a.clientName, message: a.message, status: a.status as ApprovalStatus, round: a.round, expired: isExpired(a),
    again,
    slides: slides.map((s) => ({
      id: s.id, carousel: s.carousel, carouselTitle: s.carouselTitle, caption: s.carouselCaption, position: s.position, kind: s.kind === "VIDEO" ? "VIDEO" : "IMAGEM", width: s.width, height: s.height,
      decision: s.decision as Decision, comment: s.comment, previousComment: s.previousComment,
      // o ?v muda quando a imagem é trocada, para o navegador não mostrar a antiga
      src: `/api/aprovar/${a.token}/imagem/${s.id}?v=${s.path.replace(/\.\w+$/, "").slice(-10)}`,
      changed: again && back(s),
      adjusted: again && back(s) && !!version(s),
      before: ((v) => (back(s) && v && v.kind === s.kind ? `/api/aprovar/${a.token}/versao/${v.id}` : null))(version(s)),
    })),
  };
}

/* ───────────── avisos no sininho do CRM ───────────── */
type Kind = "info" | "warning" | "success" | "danger";
const noticeId = (a: string, key: string, user: string) => `apv-${a}-${key}-${user}`;

async function team(a: Approval) {
  const managers = await db.select({ id: t.users.id }).from(t.users).where(and(inArray(t.users.role, ["ADMIN", "GESTOR"]), eq(t.users.active, true)));
  return [...new Set([...managers.map((m) => m.id), ...(a.createdBy ? [a.createdBy] : [])])];
}

/** cria ou atualiza um aviso; o mesmo assunto volta ao topo como não lido, sem empilhar repetidos */
export async function notice(a: Approval, key: string, title: string, body: string, kind: Kind) {
  const ids = await team(a);
  if (!ids.length) return;
  await db.insert(t.notifications)
    .values(ids.map((userId) => ({ id: noticeId(a.id, key, userId), userId, title: title.slice(0, 140), body: body.slice(0, 600), href: `/aprovacoes/${a.id}`, kind })))
    .onConflictDoUpdate({ target: t.notifications.id, set: { title: sql`excluded.title`, body: sql`excluded.body`, kind: sql`excluded.kind`, readAt: null, createdAt: sql`now()` } });
}
async function dropNotices(approvalId: string, key = "") {
  await db.delete(t.notifications).where(like(t.notifications.id, `apv-${approvalId}-${key}%`));
}
export const removeNotices = (approvalId: string) => dropNotices(approvalId);

/* ───────────── o que o cliente faz ───────────── */
export async function markViewed(a: Approval) {
  if (!a.viewedAt) await db.update(t.approvals).set({ viewedAt: new Date() }).where(eq(t.approvals.id, a.id));
}

function assertOpen(a: Approval) {
  if (a.status !== "AGUARDANDO") throw new ApprovalError("Esta aprovação já foi finalizada.", 409);
  if (isExpired(a)) throw new ApprovalError("O prazo deste link terminou. Peça um novo à Forte Company.", 410);
}

export async function decide(a: Approval, slideId: string, decision: "APROVADO" | "AJUSTE", comment: string) {
  assertOpen(a);
  const text = comment.trim().slice(0, COMMENT_MAX);
  const problem = decision === "AJUSTE" ? commentProblem(text) : null;
  if (problem) throw new ApprovalError(problem);
  // a condição na própria gravação impede responder depois de finalizado (duas abas abertas, por exemplo)
  const [slide] = await db.update(t.approvalSlides)
    .set({ decision, comment: decision === "AJUSTE" ? text : null, decidedAt: new Date() })
    .where(and(eq(t.approvalSlides.id, slideId), eq(t.approvalSlides.approvalId, a.id),
      sql`exists (select 1 from ${t.approvals} where ${t.approvals.id} = ${a.id} and ${t.approvals.status} = 'AGUARDANDO')`))
    .returning();
  if (!slide) throw new ApprovalError("Não encontrei este slide.", 404);

  const all = await slidesOf(a.id), many = new Set(all.map((s) => s.carousel)).size > 1;
  const label = slideLabel(slide, many), key = `r${a.round}-slide-${slide.id}`;
  if (decision === "AJUSTE") {
    await notice(a, key, `✏️ ${a.clientName} pediu ajuste: ${label.toLowerCase()}`, `“${text}” — ${a.title}`, "warning");
    // se o carrossel já tinha sido dado como aprovado, aquele aviso deixa de valer
    await dropNotices(a.id, `r${a.round}-carrossel-${slide.carousel}-`);
  } else await dropNotices(a.id, key);
  const ok = all.filter((s) => s.decision === "APROVADO").length, change = all.filter((s) => s.decision === "AJUSTE").length;
  await notice(a, `r${a.round}-andamento`, `👀 ${a.clientName} está revisando`, `${a.title}: ${ok} de ${all.length} aprovados${change ? ` · ${change} com ajuste` : ""} (última marcação: ${label.toLowerCase()} ${decision === "APROVADO" ? "aprovado" : "com ajuste"})`, "info");
}

/** o botão "Aprovar carrossel": aprova de uma vez o que ainda não tem resposta; o que tem ajuste continua com ajuste */
export async function approveCarousel(a: Approval, carousel: number) {
  assertOpen(a);
  await db.update(t.approvalSlides).set({ decision: "APROVADO", decidedAt: new Date() })
    .where(and(eq(t.approvalSlides.approvalId, a.id), eq(t.approvalSlides.carousel, carousel), eq(t.approvalSlides.decision, "PENDENTE"),
      sql`exists (select 1 from ${t.approvals} where ${t.approvals.id} = ${a.id} and ${t.approvals.status} = 'AGUARDANDO')`));
  const all = await slidesOf(a.id), mine = all.filter((s) => s.carousel === carousel);
  if (!mine.length) throw new ApprovalError("Não encontrei este carrossel.", 404);
  const many = new Set(all.map((s) => s.carousel)).size > 1, changes = mine.filter((s) => s.decision === "AJUSTE").length;
  const name = many ? `o carrossel ${carousel}` : "o carrossel", about = `${a.title}${mine[0].carouselTitle && many ? ` · ${mine[0].carouselTitle}` : ""}`;
  await dropNotices(a.id, `r${a.round}-andamento`);
  if (changes) await notice(a, `r${a.round}-carrossel-${carousel}`, `📝 ${a.clientName} revisou ${name} com ${changes} ${changes === 1 ? "ajuste" : "ajustes"}`, `${about}: ${mine.length - changes} slides aprovados.`, "warning");
  else await notice(a, `r${a.round}-carrossel-${carousel}`, `✅ ${a.clientName} aprovou ${name}`, `${about}: ${mine.length} slides aprovados.`, "success");
}

export async function finalize(a: Approval) {
  assertOpen(a);
  const slides = await slidesOf(a.id);
  const left = slides.filter((s) => s.decision === "PENDENTE").length;
  if (left) throw new ApprovalError(left === 1 ? "Falta responder 1 slide." : `Faltam ${left} slides para responder.`);
  const changes = slides.filter((s) => s.decision === "AJUSTE");
  const status: ApprovalStatus = changes.length ? "AJUSTES" : "APROVADO";
  const [done] = await db.update(t.approvals).set({ status, respondedAt: new Date() }).where(and(eq(t.approvals.id, a.id), eq(t.approvals.status, "AGUARDANDO"))).returning();
  if (!done) return;
  const many = new Set(slides.map((s) => s.carousel)).size > 1;
  await dropNotices(a.id, `r${a.round}-andamento`);
  if (changes.length) {
    await notice(a, `r${a.round}-final`, `⚠️ ${a.clientName} finalizou com ${changes.length} ${changes.length === 1 ? "ajuste" : "ajustes"}`,
      `${a.title} — ${changes.map((s) => `${slideLabel(s, many)}: ${s.comment}`).join(" | ")}`, "warning");
  } else {
    await notice(a, `r${a.round}-final`, `✅ ${a.clientName} aprovou ${many ? "todos os carrosséis" : "o carrossel inteiro"}`, `${a.title}: ${slides.length} de ${slides.length} slides aprovados. Envie as artes prontas no WhatsApp.`, "success");
  }
}

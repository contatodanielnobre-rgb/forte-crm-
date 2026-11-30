/* A ponte com o agente de ajustes (função approval-agent no Supabase): dispara quando o cliente pede mudanças,
   acompanha o andamento e decide o que acontece quando termina. */
import "server-only";
import { randomBytes } from "crypto";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { db, t } from "@/db";
import { notice, slidesOf, type Approval } from "./core";
import { ACTIVE_REVISION, slideLabel, type AgentState, type RevisionStatus, type RevisionView } from "./shared";
import { resendApproval } from "./resend";
import { signedUrls } from "./storage";

export type Revision = typeof t.approvalRevisions.$inferSelect;

/* ───────────── configuração ───────────── */
async function setting<T>(key: string) {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, key));
  return (row?.value ?? null) as T | null;
}
/** segredo que o CRM e a função de IA usam para se reconhecer; nasce sozinho na primeira vez */
export async function agentSecret() {
  const found = await setting<{ secret: string }>("agent_secret");
  if (found?.secret) return found.secret;
  await db.insert(t.settings).values({ key: "agent_secret", value: { secret: randomBytes(32).toString("hex") } }).onConflictDoNothing();
  return (await setting<{ secret: string }>("agent_secret"))!.secret;
}
/** ligado: a reaprovação reabre sozinha quando a conferência aprova. Desligado (padrão): espera a equipe olhar. */
export const autoMode = async () => !!(await setting<{ on: boolean }>("approvals_auto"))?.on;
export async function setAutoMode(on: boolean) {
  await db.insert(t.settings).values({ key: "approvals_auto", value: { on } }).onConflictDoUpdate({ target: t.settings.key, set: { value: { on } } });
}

const agentUrl = () => process.env.AGENT_URL || `${(process.env.CREATOR_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/approval-agent`;
async function call(body: object, timeout: number) {
  return fetch(agentUrl(), { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "x-agent-secret": await agentSecret() }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
}
export async function kick(revisionId: string) {
  try {
    const r = await call({ action: "tick", revision_id: revisionId }, 12_000);
    if (!r.ok) console.error("[agente] recusou", r.status);
  } catch (e) { console.error("[agente] não respondeu", e instanceof Error ? e.message : e); }
}
/** a chave da OpenAI responde e tem saldo? */
export async function pingAgent(): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await call({ action: "ping" }, 50_000);
    if (!r.ok) return { ok: false, error: `A função de IA respondeu ${r.status}.` };
    return await r.json();
  } catch { return { ok: false, error: "A função de IA não respondeu." }; }
}

/* ───────────── começar ───────────── */
/** cria um ajuste para cada slide reprovado (ou só o pedido) e dispara o agente. `base` é o endereço do CRM. */
export async function startRevisions(approvalId: string, base: string, o: { slideId?: string; extra?: string | null } = {}) {
  // a linha da aprovação fica travada enquanto os pedidos são criados: duas chamadas juntas não criam em dobro
  const made = await db.transaction(async (tx) => {
    const [a] = await tx.select().from(t.approvals).where(eq(t.approvals.id, approvalId)).for("update");
    if (!a || a.status !== "AJUSTES") return null;
    const slides = await tx.select().from(t.approvalSlides).where(eq(t.approvalSlides.approvalId, a.id)).orderBy(asc(t.approvalSlides.carousel), asc(t.approvalSlides.position));
    const wanted = slides.filter((s) => s.decision === "AJUSTE" && (!o.slideId || s.id === o.slideId));
    if (!wanted.length) return null;
    const old = await tx.select().from(t.approvalRevisions).where(and(eq(t.approvalRevisions.approvalId, a.id), eq(t.approvalRevisions.round, a.round), ne(t.approvalRevisions.status, "DESCARTADA")));
    const created: string[] = [];
    let human = 0;
    for (const s of wanted) {
      const mine = old.filter((r) => r.slideId === s.id);
      // sem pedido de refazer, um slide que já tem ajuste nesta rodada não ganha outro (o que falhou roda de novo)
      if (!o.slideId && mine.some((r) => r.status !== "FALHOU")) continue;
      if (mine.length) await tx.update(t.approvalRevisions).set({ status: "DESCARTADA", lockedUntil: null }).where(inArray(t.approvalRevisions.id, mine.map((r) => r.id)));
      const video = s.kind === "VIDEO";
      const [r] = await tx.insert(t.approvalRevisions).values({
        approvalId: a.id, slideId: s.id, round: a.round, request: s.comment || "", extra: o.extra || null, beforePath: s.path,
        callback: `${base}/api/agente`, status: video ? "HUMANO" : "FILA",
        error: video ? "Vídeos precisam ser ajustados pela equipe." : null,
        steps: [{ key: "pedido", state: video ? "error" : "doing", note: video ? "A IA ajusta apenas imagens. Troque o vídeo pela equipe." : "Recebi o pedido e já vou começar.", at: new Date().toISOString() }],
      }).returning({ id: t.approvalRevisions.id });
      if (video) human++; else created.push(r.id);
    }
    return { a, created, human };
  });
  if (!made) return 0;
  const { a, created, human } = made;
  if (created.length) {
    await notice(a, `r${a.round}-ia`, `🤖 A IA está ajustando ${created.length === 1 ? "1 slide" : `${created.length} slides`}`, `${a.title} (${a.clientName}). Acompanhe o passo a passo.`, "info");
    await Promise.all(created.map(kick));
  } else if (human) await onFinished(a.id, base);
  return created.length;
}

/** os ajustes que valem agora: o mais novo de cada slide na rodada atual */
export async function currentRevisions(a: Approval) {
  const rows = await db.select().from(t.approvalRevisions).where(and(eq(t.approvalRevisions.approvalId, a.id), eq(t.approvalRevisions.round, a.round), ne(t.approvalRevisions.status, "DESCARTADA"))).orderBy(desc(t.approvalRevisions.createdAt));
  return rows.filter((r, i) => rows.findIndex((x) => x.slideId === r.slideId) === i);
}
const running = (r: Revision) => ACTIVE_REVISION.includes(r.status as RevisionStatus);

/** a função de IA avisa que um ajuste terminou: quando todos terminam, avisa a equipe ou reabre sozinho */
export async function onFinished(approvalId: string, base: string) {
  const [a] = await db.select().from(t.approvals).where(eq(t.approvals.id, approvalId));
  if (!a || a.status !== "AJUSTES") return;
  const revs = await currentRevisions(a);
  if (!revs.length || revs.some(running)) return;
  const slides = await slidesOf(a.id);
  const asked = slides.filter((s) => s.decision === "AJUSTE");
  const many = new Set(slides.map((s) => s.carousel)).size > 1;
  const ready = asked.filter((s) => revs.some((r) => r.slideId === s.id && r.status === "PRONTA"));
  const stuck = asked.filter((s) => !ready.includes(s));
  if (!stuck.length && ready.length && (await autoMode())) {
    const sent = await resendApproval(a.id, null);
    if (sent) await notice(a, `r${a.round}-ia`, `🚀 Reaprovação pronta: mande o link para ${a.clientName}`, `${a.title}: a IA ajustou ${ready.length === 1 ? "o slide pedido" : `os ${ready.length} slides pedidos`}, conferiu e o link de reaprovação já está aberto.`, "success");
    return;
  }
  if (stuck.length) await notice(a, `r${a.round}-ia`, `🧐 A IA precisa de você em ${stuck.length === 1 ? slideLabel(stuck[0], many).toLowerCase() : `${stuck.length} slides`}`, `${a.title} (${a.clientName}). ${revs.find((r) => r.slideId === stuck[0].id)?.error ?? "Confira antes de reenviar."}`, "warning");
  else await notice(a, `r${a.round}-ia`, `✨ Ajustes prontos para conferir`, `${a.title} (${a.clientName}): veja o antes e depois e mande a reaprovação.`, "success");
}

/** se uma chamada se perdeu (queda, publicação no meio), retoma os ajustes parados */
export async function reviveStale(revs: Revision[]) {
  const now = Date.now();
  const stale = revs.filter((r) => running(r) && (r.lockedUntil ? r.lockedUntil.getTime() < now : now - r.updatedAt.getTime() > 25_000));
  await Promise.all(stale.map((r) => kick(r.id)));
  return stale.length;
}

/** retoma qualquer ajuste cuja etapa morreu há mais de um minuto (só os que ficaram para trás) */
export async function reviveAll() {
  const old = new Date(Date.now() - 60_000);
  const rows = await db.select().from(t.approvalRevisions).where(and(inArray(t.approvalRevisions.status, ACTIVE_REVISION), lt(t.approvalRevisions.updatedAt, old), or(isNull(t.approvalRevisions.lockedUntil), lt(t.approvalRevisions.lockedUntil, new Date())))).limit(6);
  return rows.length ? reviveStale(rows) : 0;
}

/** o que a tela da equipe mostra: os ajustes desta rodada; já reenviada, os que acabaram de ir para o cliente */
export async function agentState(a: Approval): Promise<{ state: AgentState; rows: Revision[] }> {
  let rows = await currentRevisions(a), sent = false;
  if (!rows.length && a.status === "AGUARDANDO" && a.round > 1) {
    rows = (await currentRevisions({ ...a, round: a.round - 1 })).filter((r) => r.status === "ENVIADA");
    sent = true;
  }
  const slides = await slidesOf(a.id), many = new Set(slides.map((s) => s.carousel)).size > 1;
  const urls = await signedUrls(rows.flatMap((r) => [r.beforePath, ...(r.resultPath ? [r.resultPath] : [])]), 3600).catch(() => new Map<string, string>());
  const views: RevisionView[] = slides.flatMap((s) => rows.filter((r) => r.slideId === s.id).map((r) => {
    const plan = r.plan as { summary?: string } | null, qa = r.check as { score?: number; verdict?: string; problems?: string[] } | null;
    return {
      id: r.id, slideId: s.id, label: slideLabel(s, many), status: r.status as RevisionStatus, request: r.request, extra: r.extra, error: r.error, summary: plan?.summary ?? null,
      attempts: r.attempts, cost: Number(r.costUsd), steps: r.steps as RevisionView["steps"], score: qa?.score ?? null, verdict: qa ? [qa.verdict, ...(qa.problems ?? [])].filter(Boolean).join(" · ") : null,
      before: urls.get(r.beforePath) ?? "", after: r.resultPath ? urls.get(r.resultPath) ?? null : null,
    };
  }));
  const waiting = sent || a.status !== "AJUSTES" ? 0 : slides.filter((x) => x.decision === "AJUSTE" && !views.some((v) => v.slideId === x.id)).length;
  return { rows: sent ? [] : rows, state: { status: a.status, round: a.round, auto: await autoMode(), sent, waiting, revisions: views } };
}

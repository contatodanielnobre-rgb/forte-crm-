/* Cliente Social Mídia: o que a tela da equipe e a página do cliente usam em comum (sem acesso ao banco). */
export type Stage = "ROTEIRO" | "ENTREGA";
export type Decision = "PENDENTE" | "APROVADO" | "AJUSTE";
export const STAGES: Stage[] = ["ROTEIRO", "ENTREGA"];
export const WEEKS = [1, 2, 3, 4] as const;
export const STAGE_LABEL: Record<Stage, string> = { ROTEIRO: "Etapa 1 · Roteiro", ENTREGA: "Etapa 2 · Entrega do material" };
export const DECISION_LABEL: Record<Decision, string> = { PENDENTE: "Aguardando", APROVADO: "Aprovado", AJUSTE: "Pediu alteração" };
export const DECISION_TONE: Record<Decision, "amber" | "green" | "brand"> = { PENDENTE: "amber", APROVADO: "green", AJUSTE: "brand" };
export const CONTENT_MAX = 6000;
export const COMMENT_MAX = 1500;
export const TOKEN_RE = /^[a-z0-9]{24,40}$/;

export interface ItemLike { stage: string; week: number; content: string | null; driveUrl: string | null; decision: string }

/** só aceita endereços http(s); qualquer outra coisa vira vazio (não vira link na página do cliente) */
export function cleanUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}

/** a semana entra na etapa quando tem o que mostrar: texto no roteiro, link na entrega */
export const isFilled = (i: ItemLike) => (i.stage === "ENTREGA" ? !!i.driveUrl : !!i.content?.trim());

export function stageSummary(items: ItemLike[], stage: Stage) {
  const list = items.filter((i) => i.stage === stage && isFilled(i));
  const ok = list.filter((i) => i.decision === "APROVADO").length, change = list.filter((i) => i.decision === "AJUSTE").length;
  return { total: list.length, ok, change, waiting: list.length - ok - change, done: list.length > 0 && ok === list.length };
}

export type StageState = "VAZIO" | "RASCUNHO" | "AGUARDANDO" | "AJUSTES" | "APROVADO";
export const STATE_LABEL: Record<StageState, string> = { VAZIO: "Não preenchido", RASCUNHO: "Ainda não enviado", AGUARDANDO: "Aguardando o cliente", AJUSTES: "Com alterações", APROVADO: "Aprovado" };
export const STATE_TONE: Record<StageState, "gray" | "amber" | "brand" | "green" | "blue"> = { VAZIO: "gray", RASCUNHO: "blue", AGUARDANDO: "amber", AJUSTES: "brand", APROVADO: "green" };
export function stageState(items: ItemLike[], stage: Stage, sentAt: Date | string | null): StageState {
  const s = stageSummary(items, stage);
  if (!s.total) return "VAZIO";
  if (s.done) return "APROVADO";
  if (s.change) return "AJUSTES";
  return sentAt ? "AGUARDANDO" : "RASCUNHO";
}

export const socialPath = (token: string, stage?: Stage) => `/aprovar/social/${token}${stage === "ENTREGA" ? "?etapa=entrega" : ""}`;

/** texto pronto para colar no grupo do WhatsApp do cliente */
export function whatsappText(stage: Stage, c: { clientName: string; name: string }, link: string) {
  return stage === "ROTEIRO"
    ? `Olá, ${c.clientName}! 👋\nOs roteiros da campanha *${c.name}* estão prontos para a sua aprovação.\n\nÉ só abrir o link, ler cada semana e tocar em *Aprovar* ou *Pedir alteração*:\n${link}`
    : `Olá, ${c.clientName}! 🎬\nO material da campanha *${c.name}* está pronto.\n\nAbra o link, veja os arquivos no Drive e toque em *Aprovar* ou *Pedir alteração* em cada semana:\n${link}`;
}

/* o que o navegador do cliente recebe */
export interface PublicItem { id: string; stage: Stage; week: number; content: string | null; driveUrl: string | null; decision: Decision; comment: string | null }
export interface PublicCampaign { clientName: string; name: string; responsible: string | null; items: PublicItem[] }

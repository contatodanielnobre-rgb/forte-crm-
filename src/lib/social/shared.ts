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

export type Kind = "REELS" | "CARROSSEL" | "POST";
export const KINDS: Kind[] = ["REELS", "CARROSSEL", "POST"];
export const KIND_LABEL: Record<Kind, string> = { REELS: "Reels", CARROSSEL: "Carrossel", POST: "Post" };
export const KIND_PLURAL: Record<Kind, string> = { REELS: "Reels", CARROSSEL: "Carrosséis", POST: "Posts" };
export const asKind = (v: unknown): Kind => (KINDS.includes(v as Kind) ? (v as Kind) : "POST");
export const kindCount = (k: Kind, n: number) => `${n} ${k === "REELS" ? (n === 1 ? "reels" : "reels") : k === "CARROSSEL" ? (n === 1 ? "carrossel" : "carrosséis") : n === 1 ? "post" : "posts"}`;

/** chave do cliente nas telas: "id:<cliente do CRM>" ou "nome:<nome digitado>" */
export const clientKey = (c: { clientId: string | null; clientName: string }) => (c.clientId ? `id:${c.clientId}` : `nome:${c.clientName}`);
export const clientPath = (key: string) => `/social-midia/cliente/${encodeURIComponent(key)}`;

export const CAPTION_MAX = 3000;
export const TITLE_MAX = 120;
export const NOTICE_MAX = 600;
export const MEDIA_MAX = 20;

/** arte ou vídeo enviado pela equipe (caminho na gaveta "aprovacoes") */
export interface Media { path: string; width: number; height: number }
export const MEDIA_PATH_RE = /^envios\/[A-Za-z0-9_-]{8,64}\.(png|jpg|webp|mp4|mov|webm)$/;
export const isVideoPath = (p: string) => /\.(mp4|mov|webm)$/i.test(p);

/** só aceita arquivos enviados pelo próprio CRM; o resto é descartado */
export function cleanMedia(v: unknown): Media[] {
  let list: unknown = v;
  if (typeof v === "string") { try { list = JSON.parse(v || "[]"); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  const out: Media[] = [];
  for (const m of list.slice(0, MEDIA_MAX)) {
    const path = String((m as Media)?.path ?? "");
    if (!MEDIA_PATH_RE.test(path) || out.some((x) => x.path === path)) continue;
    const n = (x: unknown) => Math.max(1, Math.min(20000, Math.round(Number(x) || 0))) ;
    out.push({ path, width: n((m as Media).width || 1080), height: n((m as Media).height || 1350) });
  }
  return out;
}

export interface ItemLike { stage: string; week: number; content: string | null; driveUrl: string | null; decision: string; media?: Media[] | null }

/** só aceita endereços http(s); qualquer outra coisa vira vazio (não vira link na página do cliente) */
export function cleanUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}

/** a semana entra na etapa quando tem o que mostrar: texto no roteiro; artes ou link do Drive na entrega */
export const isFilled = (i: ItemLike) => (i.stage === "ENTREGA" ? !!i.driveUrl || !!i.media?.length : !!i.content?.trim());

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
    : `Olá, ${c.clientName}! 🎬\nO material da campanha *${c.name}* está pronto.\n\nAbra o link, confira as artes e as legendas e marque cada post como *Aprovado* ou *Ajustar*:\n${link}`;
}

/* o que o navegador do cliente recebe */
export interface PublicMedia { url: string; video: boolean; width: number; height: number }
export interface PublicItem { id: string; stage: Stage; week: number; kind: Kind; title: string | null; content: string | null; caption: string | null; driveUrl: string | null; media: PublicMedia[]; decision: Decision; comment: string | null }
export interface PublicCampaign { clientName: string; name: string; responsible: string | null; notice: string | null; sentAt: { script: string | null; delivery: string | null }; reviewer: { name: string; contact: string; at: string } | null; items: PublicItem[] }

/** nome do item na página e no resumo: o título que a equipe deu ou "Semana N" */
export const itemName = (i: { week: number; title: string | null; stage: string; kind?: string | null }) => i.title?.trim() || `${i.stage === "ROTEIRO" ? "Roteiro" : KIND_LABEL[asKind(i.kind)]} · Semana ${i.week}`;

/** resumo da avaliação (o cliente manda pelo WhatsApp ou copia) */
export function reviewSummary(c: { clientName: string; name: string }, stage: Stage, reviewer: { name: string; contact: string }, items: { week: number; title: string | null; stage: string; decision: string; comment: string | null }[], general: string, when: Date) {
  const ok = items.filter((i) => i.decision === "APROVADO"), adj = items.filter((i) => i.decision === "AJUSTE");
  const data = `${when.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" })} às ${when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" })}`;
  return [
    `APROVAÇÃO · ${c.name.toUpperCase()}`,
    `Etapa: ${stage === "ROTEIRO" ? "Roteiro" : "Entrega do material"}`,
    `Cliente: ${c.clientName}`,
    `Responsável: ${reviewer.name} (${reviewer.contact})`,
    `Data: ${data}`,
    "",
    `Avaliação: ${adj.length ? "Preciso solicitar alguns ajustes" : "Todos os conteúdos estão aprovados"}`,
    "",
    `Aprovados (${ok.length}): ${ok.map(itemName).join(", ") || "nenhum"}`,
    ...(adj.length ? ["", "Ajustes por conteúdo:", ...adj.map((i) => `${itemName(i)}: ${i.comment ?? ""}`)] : []),
    ...(general ? ["", `Observações gerais: ${general}`] : []),
  ].join("\n");
}

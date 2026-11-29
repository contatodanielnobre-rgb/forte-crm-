/* Aprovação de carrosséis: tipos e textos usados no servidor e no navegador. */
export type ApprovalStatus = "AGUARDANDO" | "APROVADO" | "AJUSTES" | "ENCERRADO";
export type Decision = "PENDENTE" | "APROVADO" | "AJUSTE";
/** o que foi enviado em cada item: arte (imagem) ou vídeo */
export type MediaKind = "IMAGEM" | "VIDEO";
export const VIDEO_EXT = ["mp4", "mov", "webm"] as const;
export const IMAGE_EXT = ["png", "jpg", "webp"] as const;
export const kindOfPath = (path: string): MediaKind => (/\.(mp4|mov|webm)$/i.test(path) ? "VIDEO" : "IMAGEM");
/** como o envio aparece nas listas: só artes, só vídeos ou os dois */
export type Material = "ARTES" | "VIDEO" | "MISTO";
export const MATERIAL_LABEL: Record<Material, string> = { ARTES: "Artes", VIDEO: "Vídeo", MISTO: "Artes + vídeo" };
export const materialOf = (kinds: string[]): Material => (kinds.includes("VIDEO") ? (kinds.includes("IMAGEM") ? "MISTO" : "VIDEO") : "ARTES");

export const STATUS_LABEL: Record<ApprovalStatus, string> = { AGUARDANDO: "Aguardando o cliente", APROVADO: "Aprovado", AJUSTES: "Pediu ajustes", ENCERRADO: "Link encerrado" };
export const STATUS_TONE = { AGUARDANDO: "amber", APROVADO: "green", AJUSTES: "red", ENCERRADO: "gray" } as const;

/** palavras que sozinhas não dizem o que mudar ("não gostei", "muda isso") */
const VAGUE = new Set(("a o as os um uma de do da em no na e ou que isso isto esse essa este esta esses essas aqui ali muito muita mais menos bem so só por favor pra para com sem foi ficou fica ta está estar " +
  "nao não gostei gosto gostou curti legal bom boa ruim feio feia estranho estranha horrivel horrível errado errada ok sim muda mudar mude troca trocar troque ajusta ajustar ajuste arruma arrumar arrume melhora melhorar melhore corrige corrigir refaz refazer altera alterar alteracao alteração " +
  "slide imagem arte post tudo coisa outro outra diferente novo nova").split(" "));
/**
 * O pedido de ajuste precisa dizer O QUE mudar, sem exigir texto longo: pelo menos 2 palavras, 8 letras e alguma
 * palavra que aponte para alguma coisa ("mudar a pessoa", "cor errada", "trocar foto" passam; "não gostei" não).
 */
export function commentProblem(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}@#%$]+/gu) ?? [];
  const letters = words.join("").length;
  if (!words.length) return "Conte o que você quer mudar neste slide.";
  if (words.length < 2 || letters < 8) return "Escreva um pouco mais. Ex.: “trocar a foto” ou “a cor do texto está diferente”.";
  if (!words.some((w) => w.length >= 3 && !VAGUE.has(w) && !VAGUE.has(w.normalize("NFD").replace(/\p{Diacritic}/gu, "")))) return "O que precisa mudar? Diga se é a foto, a pessoa, o texto, a cor ou a fonte.";
  return null;
}
export const COMMENT_MAX = 1500;
export const MAX_CAROUSELS = 20;
export const MAX_SLIDES = 120;
export const CAPTION_MAX = 2200;

export interface PublicSlide {
  id: string;
  carousel: number;
  carouselTitle: string | null;
  caption: string | null;
  position: number;
  kind: MediaKind;
  width: number | null;
  height: number | null;
  decision: Decision;
  comment: string | null;
  previousComment: string | null;
  src: string;
  /** voltou nesta rodada: é nele que a reaprovação abre */
  changed: boolean;
  /** a arte dele foi trocada */
  adjusted: boolean;
  /** como estava antes da troca, para comparar */
  before: string | null;
}
export interface PublicApproval {
  title: string;
  clientName: string;
  message: string | null;
  status: ApprovalStatus;
  round: number;
  expired: boolean;
  /** reenvio com ajustes: mostra primeiro o que mudou */
  again: boolean;
  slides: PublicSlide[];
}

/** "Slide 3" ou, quando o link tem mais de um carrossel, "Carrossel 2 · slide 3" */
export const slideLabel = (s: { carousel: number; position: number }, many: boolean) => (many ? `Carrossel ${s.carousel} · slide ${s.position}` : `Slide ${s.position}`);

/** parte legível do link: cliente, título e dia */
export function slugify(client: string, title: string, date = new Date()) {
  const clean = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" }).format(date).replace("/", "-");
  const words = clean(`${client} ${title}`).slice(0, 60).replace(/-+$/, "");
  return `${words || "carrossel"}-${day}`;
}

/** da segunda rodada em diante o link é o de reaprovação (abre direto no que mudou) */
export const approvalPath = (a: { slug: string; token: string; round: number }) => `/${a.round > 1 ? "reaprovar" : "aprovar"}/${a.slug}/${a.token}`;

/* ───────────── ajustes feitos pela IA ───────────── */
export type RevisionStatus = "FILA" | "ANALISANDO" | "GERANDO" | "CONFERINDO" | "PRONTA" | "HUMANO" | "FALHOU" | "ENVIADA" | "DESCARTADA";
export const ACTIVE_REVISION: RevisionStatus[] = ["FILA", "ANALISANDO", "GERANDO", "CONFERINDO"];
export const REVISION_STEPS: [key: string, label: string][] = [["pedido", "Lendo o pedido do cliente"], ["estudio", "Abrindo o estúdio do carrossel"], ["plano", "Planejando o ajuste"], ["criar", "Criando a nova arte"], ["conferir", "Conferindo se ficou como pedido"], ["pronto", "Pronto"]];
export interface RevisionView {
  id: string; slideId: string; label: string; status: RevisionStatus; request: string; extra: string | null; error: string | null; summary: string | null; attempts: number; cost: number;
  steps: { key: string; state: "doing" | "done" | "error"; note: string; at: string }[]; score: number | null; verdict: string | null; before: string; after: string | null;
}

export interface AgentState {
  status: string; round: number; auto: boolean;
  /** os ajustes mostrados já foram para o cliente na reaprovação */
  sent: boolean;
  /** slides com ajuste pedido que a IA ainda não pegou */
  waiting: number;
  revisions: RevisionView[];
}

/** o endereço que o cliente consegue abrir: o público do projeto (os outros endereços da Vercel pedem login).
    No computador, fica vazio e vale o endereço da própria tela. Usar só no servidor. */
export const publicBase = () => (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");

/** abre a conversa no WhatsApp com o texto pronto (sem número, a pessoa escolhe o contato) */
export function whatsappLink(phone: string | null | undefined, text: string) {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return `https://wa.me/${d.length >= 12 ? d : ""}?text=${encodeURIComponent(text)}`;
}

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

export const COMMENT_MIN = 3;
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
}
export interface PublicApproval {
  title: string;
  clientName: string;
  message: string | null;
  status: ApprovalStatus;
  round: number;
  expired: boolean;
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

export const approvalPath = (a: { slug: string; token: string }) => `/aprovar/${a.slug}/${a.token}`;

/** o endereço que o cliente consegue abrir: o público do projeto (os outros endereços da Vercel pedem login).
    No computador, fica vazio e vale o endereço da própria tela. Usar só no servidor. */
export const publicBase = () => (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");

/** abre a conversa no WhatsApp com o texto pronto (sem número, a pessoa escolhe o contato) */
export function whatsappLink(phone: string | null | undefined, text: string) {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return `https://wa.me/${d.length >= 12 ? d : ""}?text=${encodeURIComponent(text)}`;
}

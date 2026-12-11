import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { cloudConfigured } from "./cloud-api";
import { zernioConfigured } from "./zernio";

/**
 * Qual canal o WhatsApp do CRM usa. O Zernio tem prioridade quando configurado;
 * senão, a Cloud API oficial da Meta (credenciais próprias). Sem nenhum dos dois, nada é enviado.
 */
export type WhatsAppProvider = "zernio" | "meta";
export function whatsappProvider(): WhatsAppProvider | null {
  if (zernioConfigured()) return "zernio";
  if (cloudConfigured()) return "meta";
  return null;
}
export const whatsappReadyAny = () => whatsappProvider() !== null;

// ───────────── Link temporário de mídia (para o Zernio baixar o anexo que vamos enviar) ─────────────
const secret = () => process.env.AUTH_SECRET || "dev-secret-change-me";
const sign = (id: string, exp: number) => createHmac("sha256", `${secret()}:chat-media`).update(`${id}.${exp}`).digest("hex");

export function appBaseUrl() {
  const u = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
  if (!u) throw new Error("Defina APP_URL para enviar arquivos pelo Zernio.");
  return u.replace(/\/$/, "");
}

/** URL pública assinada e com validade curta (padrão 1h) para um arquivo do chat. */
export function signedMediaUrl(mediaId: string, ttlSec = 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${appBaseUrl()}/api/chat-media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sign(mediaId, exp)}`;
}

export function verifyMediaSignature(mediaId: string, exp: string | null, sig: string | null) {
  const e = Number(exp);
  if (!sig || !Number.isFinite(e) || e < Date.now() / 1000) return false;
  const a = Buffer.from(sig, "hex"), b = Buffer.from(sign(mediaId, e), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

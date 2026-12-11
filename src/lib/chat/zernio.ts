import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { WhatsAppApiError } from "./cloud-api";

/**
 * Cliente do Zernio (https://docs.zernio.com) — API unificada de WhatsApp/redes sociais.
 * Quando configurado, o FORTE CHAT e o SALES COP enviam e recebem WhatsApp pelo Zernio
 * (o Zernio fala com a Cloud API da Meta por baixo; não é preciso app próprio na Meta).
 *
 * Variáveis:
 *  ZERNIO_API_KEY               chave da API (Zernio → Settings → API Keys)
 *  ZERNIO_WHATSAPP_ACCOUNT_ID   accountId do número de WhatsApp conectado no Zernio
 *  ZERNIO_WEBHOOK_SECRET        segredo escolhido por nós e cadastrado no webhook do Zernio (assinatura X-Zernio-Signature)
 *  ZERNIO_API_URL               (opcional) padrão https://api.zernio.com/v2
 */
const API = () => (process.env.ZERNIO_API_URL || "https://api.zernio.com/v2").replace(/\/$/, "");

export function zernioConfigured() { return !!(process.env.ZERNIO_API_KEY && process.env.ZERNIO_WHATSAPP_ACCOUNT_ID); }
export const zernioAccountId = () => process.env.ZERNIO_WHATSAPP_ACCOUNT_ID ?? "";

/** Estende WhatsAppApiError para que o processador de agendamentos trate falhas transitórias do mesmo jeito. */
export class ZernioApiError extends WhatsAppApiError {
  constructor(message: string, public zernioCode?: string, status?: number, transient = false) { super(message, undefined, status, transient); }
}

type ZernioErrorBody = { error?: { code?: string; message?: string; retryable?: boolean } | string; message?: string };

export async function zernio<T>(path: string, init: RequestInit & { json?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const key = process.env.ZERNIO_API_KEY;
  if (!key) throw new ZernioApiError("Zernio não configurado (ZERNIO_API_KEY).");
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, accept: "application/json", ...(init.headers as Record<string, string>) };
  let body = init.body;
  if (init.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(init.json); }
  if (init.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;
  let r: Response;
  try { r = await fetch(`${API()}${path}`, { ...init, headers, body, cache: "no-store" }); }
  catch (e) { throw new ZernioApiError(`Falha de rede ao falar com o Zernio: ${(e as Error).message}`, undefined, undefined, true); }
  const json = (await r.json().catch(() => ({}))) as ZernioErrorBody & T;
  if (!r.ok) {
    const err = typeof json.error === "object" ? json.error : undefined;
    const code = err?.code ?? (typeof json.error === "string" ? json.error : undefined);
    const msg = humanZernioError(code, err?.message || json.message || `HTTP ${r.status}`);
    throw new ZernioApiError(msg, code, r.status, err?.retryable ?? (r.status >= 500 || r.status === 429));
  }
  return json;
}

export function humanZernioError(code: string | undefined, fallback: string) {
  switch (code) {
    case "missing_credentials": case "invalid_credentials": return "Chave da API do Zernio inválida ou ausente.";
    case "insufficient_balance": case "usage_limit_reached": case "PAYMENT_REQUIRED": case "workspace_billing_required": return "Conta do Zernio sem saldo/plano para enviar mensagens.";
    case "recipient_must_message_first": return "Fora da janela de 24h: só é possível enviar um modelo (template) aprovado.";
    case "rate_limited": case "new_contact_limit": case "ApiKeyRateLimited": return "Limite de envio do Zernio/Meta atingido. Tente novamente em instantes.";
    case "attachment_fetch_failed": return "O Zernio não conseguiu baixar o arquivo anexado.";
    case "account_parked": case "account_read_only": return "O número de WhatsApp no Zernio está pausado ou somente leitura.";
    default: return fallback;
  }
}

export type ZernioSend =
  | { kind: "text"; text: string }
  | { kind: "image" | "audio" | "document" | "video"; url: string; caption?: string | null; filename?: string | null; voice?: boolean }
  | { kind: "template"; name: string; language: string; params: string[] };

/** Envia uma mensagem de WhatsApp para um número (E.164 sem "+"). Retorna o id da mensagem no Zernio. */
export async function zernioSend(to: string, p: ZernioSend, opts: { idempotencyKey: string; replyTo?: string | null }) {
  const req: Record<string, unknown> = { accountId: zernioAccountId(), to: to.startsWith("+") ? to : `+${to}` };
  if (opts.replyTo) req.replyTo = opts.replyTo;
  if (p.kind === "text") Object.assign(req, { message: p.text.slice(0, 4096) });
  else if (p.kind === "template") {
    Object.assign(req, { template: { elements: [{ name: p.name, language: p.language, ...(p.params.length ? { components: [{ type: "body", parameters: p.params.map((text) => ({ type: "text", text })) }] } : {}) }] } });
  } else {
    Object.assign(req, {
      attachmentUrl: p.url, attachmentType: p.kind === "document" ? "file" : p.kind,
      ...(p.filename && p.kind === "document" ? { attachmentName: p.filename } : {}),
      ...(p.caption && p.kind !== "audio" ? { message: p.caption.slice(0, 1024) } : {}),
      ...(p.voice ? { voiceNote: true } : {}),
    });
  }
  const res = await zernio<{ messageId?: string; conversationId?: string; data?: { messageId?: string; conversationId?: string } }>("/messages", { method: "POST", json: req, idempotencyKey: opts.idempotencyKey });
  const messageId = res.messageId ?? res.data?.messageId;
  if (!messageId) throw new ZernioApiError("O Zernio não retornou o ID da mensagem.");
  return { messageId, conversationId: res.conversationId ?? res.data?.conversationId ?? null, request: req };
}

/** Baixa um anexo recebido (URLs de WhatsApp no Zernio exigem a API key). */
export async function zernioDownload(url: string) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${process.env.ZERNIO_API_KEY}` }, cache: "no-store" });
  if (!r.ok) throw new ZernioApiError(`Falha ao baixar anexo do Zernio (${r.status}).`, undefined, r.status, r.status >= 500);
  return { data: Buffer.from(await r.arrayBuffer()), mimeType: (r.headers.get("content-type") ?? "application/octet-stream").split(";")[0] };
}

export type ZernioTemplate = { name: string; language: string; category: string; body: string; params: number };
/** Modelos aprovados do número no Zernio (lidos ao vivo da Meta). */
export async function zernioTemplates(): Promise<ZernioTemplate[]> {
  type Raw = { name: string; language: string; status?: string; category?: string; components?: { type: string; text?: string }[] };
  const res = await zernio<{ data?: Raw[]; templates?: Raw[] } | Raw[]>(`/channels/whatsapp/${encodeURIComponent(zernioAccountId())}/templates`);
  const list: Raw[] = Array.isArray(res) ? res : res.data ?? res.templates ?? [];
  return list.filter((x) => !x.status || x.status.toUpperCase() === "APPROVED").map((x) => {
    const body = x.components?.find((c) => c.type?.toUpperCase() === "BODY")?.text ?? "";
    return { name: x.name, language: x.language, category: x.category ?? "", body, params: new Set(body.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size };
  });
}

/** Valida X-Zernio-Signature: HMAC-SHA256 (hex) do corpo bruto com ZERNIO_WEBHOOK_SECRET. Sem segredo configurado, rejeita. */
export function verifyZernioSignature(rawBody: string, header: string | null) {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(header.trim().replace(/^sha256=/, ""), "hex"), b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function zernioIntegrationStatus() {
  return [
    { key: "ZERNIO_API_KEY", ok: !!process.env.ZERNIO_API_KEY, label: "Chave da API do Zernio", required: true },
    { key: "ZERNIO_WHATSAPP_ACCOUNT_ID", ok: !!process.env.ZERNIO_WHATSAPP_ACCOUNT_ID, label: "ID da conta de WhatsApp no Zernio (accountId)", required: true },
    { key: "ZERNIO_WEBHOOK_SECRET", ok: !!process.env.ZERNIO_WEBHOOK_SECRET, label: "Segredo do webhook do Zernio (recebimento)", required: true },
    { key: "BLOB_READ_WRITE_TOKEN", ok: !!process.env.BLOB_READ_WRITE_TOKEN, label: "Armazenamento de arquivos (Vercel Blob)", required: true },
    { key: "CRON_SECRET", ok: !!process.env.CRON_SECRET, label: "Segredo do processador de agendamentos", required: true },
  ];
}

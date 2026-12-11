import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { logExecution } from "@/lib/salescop/log";
import { processWhatsAppBody } from "./webhook";
import { verifyZernioSignature, zernioAccountId } from "./zernio";

type ZAttachment = { type?: string; originalType?: string; mimeType?: string; url?: string; unavailableReason?: string; payload?: { voice?: boolean } };
type ZMessage = {
  id: string; platformMessageId?: string; platform?: string; direction?: string; text?: string | null; sentAt?: string;
  attachments?: ZAttachment[]; sender?: { name?: string; phoneNumber?: string; username?: string };
};
type ZEvent = {
  id: string; event: string; timestamp?: string; test?: boolean; message?: ZMessage; statusAt?: string;
  error?: { code?: string | number; message?: string } | null; account?: { accountId?: string; id?: string }; metadata?: { standby?: boolean } | null;
};

const STATUS: Record<string, string> = { "message.sent": "sent", "message.delivered": "delivered", "message.read": "read", "message.failed": "failed" };
const KIND: Record<string, string> = { image: "image", video: "video", audio: "audio", file: "document", document: "document", sticker: "sticker" };
const unix = (iso?: string) => String(Math.floor((iso ? Date.parse(iso) : Date.now()) / 1000));

/** Converte um evento do Zernio para o formato do webhook da Meta, reaproveitando todo o processamento existente. */
export function zernioToMetaShape(ev: ZEvent) {
  const m = ev.message;
  if (!m) return null;
  const status = STATUS[ev.event];
  if (status) {
    // guardamos o id do Zernio nos envios; mandamos os dois ids para casar com o que existir no banco
    const ids = [m.id, m.platformMessageId].filter(Boolean) as string[];
    const errors = ev.error ? [{ message: ev.error.message ?? String(ev.error.code ?? "Falha na entrega") }] : undefined;
    return { entry: [{ changes: [{ field: "messages", value: { statuses: ids.map((id) => ({ id, status, timestamp: unix(ev.statusAt), errors })) } }] }] };
  }
  if (ev.event !== "message.received") return null;
  if (m.platform && m.platform !== "whatsapp") return null;
  if (m.direction && !/^in/i.test(m.direction)) return null;
  if (ev.metadata?.standby) return null; // outra aplicação está atendendo a conversa
  const from = (m.sender?.phoneNumber ?? "").replace(/\D/g, "");
  if (!from) return null;
  const att = m.attachments?.find((a) => a.url && !a.unavailableReason);
  const id = m.platformMessageId || m.id;
  let wa: Record<string, unknown>;
  if (att) {
    const type = KIND[att.type ?? ""] ?? "document";
    wa = { id, from, timestamp: unix(m.sentAt), type, [type]: { id: `zernio:${m.id}`, url: att.url, mime_type: att.mimeType, caption: m.text ?? undefined, voice: att.payload?.voice } };
  } else wa = { id, from, timestamp: unix(m.sentAt), type: "text", text: { body: m.text ?? "" } };
  return { entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: from, profile: { name: m.sender?.name } }], messages: [wa] } }] }] };
}

export async function handleZernioWebhook(req: NextRequest) {
  const raw = await req.text();
  if (!verifyZernioSignature(raw, req.headers.get("x-zernio-signature"))) {
    await logExecution({ kind: "whatsapp", action: "zernio-webhook", status: "BLOQUEADO", summary: "Webhook do Zernio rejeitado: assinatura X-Zernio-Signature inválida ou ZERNIO_WEBHOOK_SECRET ausente." });
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }
  let ev: ZEvent;
  try { ev = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  if (ev.test) return NextResponse.json({ ok: true, test: true });
  const acc = ev.account?.accountId ?? ev.account?.id;
  if (acc && zernioAccountId() && acc !== zernioAccountId()) return NextResponse.json({ ok: true, ignored: "outra conta" });
  const body = zernioToMetaShape(ev);
  if (!body) return NextResponse.json({ ok: true, ignored: ev.event });
  try {
    const r = await processWhatsAppBody(body);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("zernio webhook", e);
    // 500 faz o Zernio tentar de novo; o processamento é idempotente pelo id da mensagem
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

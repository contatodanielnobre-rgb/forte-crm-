import type { NextRequest } from "next/server";
import { handleZernioWebhook } from "@/lib/chat/zernio-webhook";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Webhook do Zernio (message.received, message.delivered, message.read, message.failed). Protegido pela assinatura X-Zernio-Signature. */
export async function POST(req: NextRequest) { return handleZernioWebhook(req); }

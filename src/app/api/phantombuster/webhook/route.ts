/* Webhook do Phantombuster: POST /api/phantombuster/webhook?chave=SEGREDO
 * Configurado no Phantom em Settings → Advanced Notification Settings → Webhook.
 * O Phantombuster não manda cabeçalhos próprios, por isso o segredo vai no endereço (como a documentação sugere).
 * Atenção: qualquer resposta 4xx (fora a chave errada) faz o Phantombuster DESCADASTRAR o webhook, e ele espera no máximo 11 s.
 * Por isso respondemos 200 na hora e importamos depois da resposta (after). */
import { NextResponse, after, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { getPhantomSettings, handleWebhook } from "@/lib/phantombuster/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const given = Buffer.from(req.nextUrl.searchParams.get("chave") ?? "");
  const real = Buffer.from((await getPhantomSettings()).webhookSecret);
  if (!real.length || given.length !== real.length || !timingSafeEqual(given, real)) return NextResponse.json({ ok: false, error: "Chave inválida." }, { status: 401 });

  let payload: Record<string, unknown> = {};
  try { payload = ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return NextResponse.json({ ok: true, ignored: "corpo inválido" }); }
  after(() => handleWebhook(payload));
  return NextResponse.json({ ok: true });
}

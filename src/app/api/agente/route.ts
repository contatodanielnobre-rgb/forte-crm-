/* A função de IA avisa aqui quando um ajuste termina. Só quem tem o segredo (o próprio sistema) consegue chamar. */
import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { agentSecret, onFinished } from "@/lib/approvals/agent";
import { publicBase } from "@/lib/approvals/shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const given = Buffer.from(req.headers.get("x-agent-secret") ?? ""), real = Buffer.from(await agentSecret());
  if (given.length !== real.length || !timingSafeEqual(given, real)) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { approval_id?: unknown } | null;
  if (typeof body?.approval_id !== "string" || !/^[a-z0-9]{10,40}$/.test(body.approval_id)) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  await onFinished(body.approval_id, publicBase() || req.nextUrl.origin);
  return NextResponse.json({ ok: true });
}

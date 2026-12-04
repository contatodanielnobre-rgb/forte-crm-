/* Entrada automática de leads (site, Meta Ads via Make/Zapier/n8n, landing pages).
 * POST /api/leads/entrada?chave=CHAVE  — JSON ou formulário (application/x-www-form-urlencoded / multipart).
 * Campos aceitos: nome|name, whatsapp|telefone|phone, email, empresa|company, mensagem|message, origem|source, campanha|utm_campaign.
 * A chave fica em Configurações → Entrada de leads e pode ser trocada a qualquer momento. */
import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "crypto";
import { getIntakeSettings, intakeLead, normalizeIntake } from "@/lib/services/lead-intake";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-Forte-Key" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }

export async function POST(req: NextRequest) {
  const ct = req.headers.get("content-type") ?? "";
  let raw: Record<string, unknown> = {};
  try {
    if (ct.includes("application/json")) raw = ((await req.json()) ?? {}) as Record<string, unknown>;
    else raw = Object.fromEntries((await req.formData()).entries());
  } catch { return json({ ok: false, error: "Corpo da requisição inválido." }, 400); }

  const given = Buffer.from(String(req.headers.get("x-forte-key") ?? req.nextUrl.searchParams.get("chave") ?? raw.chave ?? ""));
  const real = Buffer.from((await getIntakeSettings()).key);
  if (given.length !== real.length || !timingSafeEqual(given, real)) return json({ ok: false, error: "Chave inválida." }, 401);

  const redirect = typeof raw.redirect === "string" && /^https:\/\//.test(raw.redirect) ? raw.redirect : null;
  if (raw.website) return redirect ? NextResponse.redirect(redirect, 303) : json({ ok: true }); // campo-isca contra robôs
  try {
    const r = await intakeLead(normalizeIntake(raw));
    return redirect ? NextResponse.redirect(redirect, 303) : json({ ok: true, ...r });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 422);
  }
}

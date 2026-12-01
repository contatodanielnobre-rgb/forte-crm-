import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { exchangeCode, saveAccount } from "@/lib/google/calendar";

export const dynamic = "force-dynamic";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");

/** Retorno do Google (URI cadastrada no Google Cloud: https://forte-crm.vercel.app/api/google/callback). */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const back = (status: string) => NextResponse.redirect(`${origin}/agenda?google=${status}`);
  const user = await getSession();
  if (!user) return NextResponse.redirect(`${origin}/login?next=/agenda`);
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return back(sp.get("error") === "access_denied" ? "cancelado" : "erro");
  const code = sp.get("code"); const state = sp.get("state");
  if (!code || !state) return back("erro");
  try {
    const { payload } = await jwtVerify(state, secret());
    if (payload.sub !== user.id || payload.purpose !== "google-connect") return back("erro");
  } catch { return back("expirado"); }
  try {
    const tok = await exchangeCode(code, origin);
    if (!tok.scope?.includes("calendar.events")) return back("sem-permissao");
    await saveAccount(user.id, tok);
    await audit(user.id, "update", "google_account", user.id, `Google Agenda conectado (${tok.email})`);
    return back("conectado");
  } catch (e) {
    console.error("[google] callback", e instanceof Error ? e.message : e);
    return back("erro");
  }
}

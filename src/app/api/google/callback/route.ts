import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { backfillUser, connectAccount, googleRedirectUri } from "@/lib/google/calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");

export async function GET(req: NextRequest) {
  const back = (q: string) => NextResponse.redirect(new URL(`/perfil?google=${q}`, req.url));
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL("/login?next=/perfil", req.url));
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return back("cancelado");
  try {
    const { payload } = await jwtVerify(sp.get("state") ?? "", secret());
    if (payload.sub !== user.id || payload.p !== "google") return back("erro");
    const email = await connectAccount(user.id, sp.get("code") ?? "", googleRedirectUri(req.nextUrl.origin));
    await audit(user.id, "update", "user", user.id, `Google Agenda conectado (${email})`);
    await backfillUser(user.id);
    return back("ok");
  } catch (e) {
    console.error("[google-agenda] callback", e);
    return NextResponse.redirect(new URL(`/perfil?google=erro&msg=${encodeURIComponent(String((e as Error).message).slice(0, 200))}`, req.url));
  }
}

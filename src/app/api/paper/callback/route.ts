import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { connectPaper, paperRedirectUri } from "@/lib/paper/client";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");
const BACK = "/configuracoes?s=integracoes";

export async function GET(req: NextRequest) {
  const back = (q: string) => { const r = NextResponse.redirect(new URL(`${BACK}&paper=${q}`, req.url)); r.cookies.delete({ name: "paper_pkce", path: "/api/paper" }); return r; };
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(BACK)}`, req.url));
  if (!can(user.role, "settings.manage")) return back("erro");
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return back("cancelado");
  try {
    const { payload } = await jwtVerify(sp.get("state") ?? "", secret());
    const verifier = req.cookies.get("paper_pkce")?.value;
    if (payload.sub !== user.id || payload.p !== "paper" || !verifier) return back("erro");
    await connectPaper(sp.get("code") ?? "", paperRedirectUri(req.nextUrl.origin), verifier, user.id);
    await audit(user.id, "update", "settings", "paper", "Paper (paper.design) conectado");
    return back("ok");
  } catch (e) {
    console.error("[paper] callback", e);
    const r = NextResponse.redirect(new URL(`${BACK}&paper=erro&msg=${encodeURIComponent(String((e as Error).message).slice(0, 200))}`, req.url));
    r.cookies.delete({ name: "paper_pkce", path: "/api/paper" });
    return r;
  }
}

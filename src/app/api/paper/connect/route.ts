import { NextResponse, type NextRequest } from "next/server";
import { SignJWT } from "jose";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { newVerifier, paperAuthUrl, paperRedirectUri } from "@/lib/paper/client";

export const dynamic = "force-dynamic";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");
const BACK = "/configuracoes?s=integracoes";

/** Inicia o login no Paper (OAuth + PKCE). Só administradores conectam a conta da agência. */
export async function GET(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(BACK)}`, req.url));
  if (!can(user.role, "settings.manage")) return NextResponse.redirect(new URL("/sem-acesso", req.url));
  try {
    const verifier = newVerifier();
    const state = await new SignJWT({ sub: user.id, p: "paper" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
    const res = NextResponse.redirect(await paperAuthUrl(paperRedirectUri(req.nextUrl.origin), state, verifier));
    res.cookies.set("paper_pkce", verifier, { httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/paper", maxAge: 600 });
    return res;
  } catch (e) {
    console.error("[paper] connect", e);
    return NextResponse.redirect(new URL(`${BACK}&paper=erro&msg=${encodeURIComponent(String((e as Error).message).slice(0, 200))}`, req.url));
  }
}

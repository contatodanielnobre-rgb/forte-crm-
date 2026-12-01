import { NextResponse, type NextRequest } from "next/server";
import { SignJWT } from "jose";
import { getSession } from "@/lib/auth";
import { authUrl, googleConfigured, googleRedirectUri } from "@/lib/google/calendar";

export const dynamic = "force-dynamic";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");

/** Inicia o OAuth do Google para o usuário logado. */
export async function GET(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.redirect(new URL("/login?next=/perfil", req.url));
  if (!googleConfigured()) return NextResponse.redirect(new URL("/perfil?google=nao-configurado", req.url));
  const state = await new SignJWT({ sub: user.id, p: "google" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
  return NextResponse.redirect(authUrl(googleRedirectUri(req.nextUrl.origin), state));
}

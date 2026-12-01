import { NextResponse, type NextRequest } from "next/server";
import { SignJWT } from "jose";
import { getSession } from "@/lib/auth";
import { authUrl, googleConfigured } from "@/lib/google/calendar";

export const dynamic = "force-dynamic";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");

/** Inicia a conexão do Google Agenda do usuário logado. */
export async function GET(req: NextRequest) {
  const user = await getSession();
  const origin = req.nextUrl.origin;
  if (!user) return NextResponse.redirect(`${origin}/login?next=/agenda`);
  if (!googleConfigured()) return NextResponse.redirect(`${origin}/agenda?google=nao-configurado`);
  const state = await new SignJWT({ sub: user.id, purpose: "google-connect" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secret());
  return NextResponse.redirect(authUrl(origin, state));
}

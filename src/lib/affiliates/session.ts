import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";

/** Sessão do portal do afiliado — cookie e "audience" próprios, separada da sessão da equipe. */
const COOKIE = "forte_affiliate";
const AUD = "forte-affiliate";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET || "dev-secret-change-me");

export async function createAffiliateSession(affiliateId: string) {
  const token = await new SignJWT({ sub: affiliateId }).setProtectedHeader({ alg: "HS256" }).setAudience(AUD).setIssuedAt().setExpirationTime("30d").sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
}
export async function destroyAffiliateSession() { (await cookies()).delete(COOKIE); }

export async function getAffiliate() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { audience: AUD });
    const [a] = await db.select().from(t.affiliates).where(eq(t.affiliates.id, String(payload.sub)));
    if (!a || a.status !== "ATIVO") return null;
    return a;
  } catch { return null; }
}

export async function requireAffiliate() {
  const a = await getAffiliate();
  if (!a) redirect("/afiliado/entrar");
  return a;
}

/* Versão anterior de um slide, para o cliente comparar na reaprovação. */
import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, t } from "@/db";
import { findByToken } from "@/lib/approvals/core";
import { signedUrls } from "@/lib/approvals/storage";

export const dynamic = "force-dynamic";
const missing = () => new NextResponse("Imagem indisponível.", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string; versionId: string }> }) {
  const { token, versionId } = await params;
  const a = await findByToken(token);
  if (!a) return missing();
  const [v] = await db.select().from(t.approvalSlideVersions).where(and(eq(t.approvalSlideVersions.id, versionId), eq(t.approvalSlideVersions.approvalId, a.id)));
  // só a versão imediatamente anterior à rodada atual aparece para o cliente
  if (!v || v.round !== a.round - 1) return missing();
  try {
    const url = (await signedUrls([v.path], 900)).get(v.path);
    return url ? NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, max-age=600", "X-Robots-Tag": "noindex" } }) : missing();
  } catch (e) {
    console.error("[aprovar/versao]", e instanceof Error ? e.message : e);
    return missing();
  }
}

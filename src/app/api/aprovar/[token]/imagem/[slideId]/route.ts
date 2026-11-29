/* Imagem de um slide do link: confere a parte secreta e manda para um endereço temporário do armazenamento. */
import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, t } from "@/db";
import { findByToken } from "@/lib/approvals/core";
import { signedUrls } from "@/lib/approvals/storage";

export const dynamic = "force-dynamic";
const missing = () => new NextResponse("Imagem indisponível.", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; slideId: string }> }) {
  const { token, slideId } = await params;
  const a = await findByToken(token);
  if (!a) return missing();
  const [slide] = await db.select().from(t.approvalSlides).where(and(eq(t.approvalSlides.id, slideId), eq(t.approvalSlides.approvalId, a.id)));
  if (!slide) return missing();
  try {
    const url = (await signedUrls([slide.path], 900)).get(slide.path);
    if (!url) return missing();
    // ?baixar=1 salva o arquivo em vez de só mostrar
    const to = req.nextUrl.searchParams.has("baixar") ? `${url}&download=${encodeURIComponent(`slide-${slide.carousel}-${slide.position}.${slide.path.split(".").pop()}`)}` : url;
    return NextResponse.redirect(to, { status: 302, headers: { "Cache-Control": "private, max-age=600", "X-Robots-Tag": "noindex" } });
  } catch (e) {
    console.error("[aprovar/imagem]", e instanceof Error ? e.message : e);
    return missing();
  }
}

import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { readChatFile } from "@/lib/chat/storage";
import { verifyMediaSignature } from "@/lib/chat/provider";

export const dynamic = "force-dynamic";

/** Entrega um arquivo do chat por link assinado e temporário (usado pelo Zernio para buscar anexos enviados). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sp = new URL(req.url).searchParams;
  if (!verifyMediaSignature(id, sp.get("exp"), sp.get("sig"))) return new Response("Link inválido ou expirado.", { status: 403 });
  const m = await db.query.chatMedia.findFirst({ where: eq(t.chatMedia.id, id) });
  if (!m) return new Response("Arquivo não encontrado.", { status: 404 });
  const data = await readChatFile(m);
  return new Response(new Uint8Array(data), { headers: { "content-type": m.mimeType, "content-length": String(data.length), "cache-control": "private, no-store", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(m.fileName)}`, "x-content-type-options": "nosniff" } });
}

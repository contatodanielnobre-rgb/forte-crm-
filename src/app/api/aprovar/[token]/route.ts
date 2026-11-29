/* Link do cliente (sem login): consultar, marcar cada slide e finalizar. A parte secreta do link é a chave. */
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { startRevisions } from "@/lib/approvals/agent";
import { publicBase } from "@/lib/approvals/shared";
import { ApprovalError, approveCarousel, decide, finalize, findByToken, markViewed, publicView, slidesOf } from "@/lib/approvals/core";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const HEAD = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("abrir") }),
  z.object({ action: z.literal("marcar"), slideId: z.string().min(1).max(40), decision: z.enum(["APROVADO", "AJUSTE"]), comment: z.string().max(4000).default(""), round: z.number().int() }),
  z.object({ action: z.literal("carrossel"), carousel: z.number().int().min(1).max(200), round: z.number().int() }),
  z.object({ action: z.literal("finalizar"), round: z.number().int() }),
]);
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status, headers: HEAD });
const gone = () => fail("Este link não está mais disponível.", 404);

async function view(token: string) {
  const a = await findByToken(token);
  return a ? NextResponse.json(await publicView(a, await slidesOf(a.id)), { headers: HEAD }) : gone();
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  return view((await params).token);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // só o próprio site manda respostas (uma página de fora não consegue marcar em nome de quem abriu o link)
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return fail("Origem não permitida.", 403);
  const raw = await req.text();
  if (raw.length > 10_000) return fail("Texto grande demais.", 413);
  let body: z.infer<typeof Body>;
  try { body = Body.parse(JSON.parse(raw)); } catch { return fail("Pedido inválido."); }
  try {
    const a = await findByToken(token);
    if (!a) return gone();
    if (body.action === "abrir") await markViewed(a);
    else {
      // se a equipe reenviou com correções enquanto a página estava aberta, o cliente precisa ver a nova versão
      if (body.round !== a.round) return fail("Chegou uma versão nova. Atualize a página para conferir.", 409);
      if (body.action === "marcar") await decide(a, body.slideId, body.decision, body.comment);
      else if (body.action === "carrossel") await approveCarousel(a, body.carousel);
      else {
        await finalize(a);
        // com ajustes pedidos, a IA começa em seguida (sem fazer o cliente esperar)
        const base = publicBase() || req.nextUrl.origin;
        after(() => startRevisions(a.id, base).catch((e) => console.error("[aprovar] agente", e instanceof Error ? e.message : e)));
      }
    }
    return view(token);
  } catch (e) {
    if (e instanceof ApprovalError) return fail(e.message, e.status);
    console.error("[aprovar]", e instanceof Error ? e.message : e);
    return fail("Não consegui salvar agora. Tente de novo.", 500);
  }
}

/* Gravações da equipe nas aprovações. São chamadas comuns (não "server actions"): a resposta não se perde se a tela
   navegar ou se atualizar enquanto salva. */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { closeApproval, createApproval, deleteApproval, reopenApproval, replaceSlide, requestUploads } from "@/lib/approvals/team";

export const dynamic = "force-dynamic";
// copiar muitos slides do Criador leva alguns segundos
export const maxDuration = 60;

const id = z.string().min(1).max(40);
const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("enviar"), types: z.unknown() }),
  z.object({ op: z.literal("criar"), input: z.unknown() }),
  z.object({ op: z.literal("trocar"), id, slideId: id, source: z.unknown() }),
  z.object({ op: z.literal("reenviar"), id }),
  z.object({ op: z.literal("encerrar"), id }),
  z.object({ op: z.literal("excluir"), id }),
]);
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: NextRequest) {
  // só telas do próprio CRM podem gravar (o login vai por cookie)
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host") || !req.headers.get("content-type")?.includes("application/json")) return fail("Origem não permitida.", 403);
  const user = await getSession();
  if (!user) return fail("Sessão expirada. Entre novamente.", 401);
  if (!can(user.role, "approvals.manage")) return fail("Seu perfil não pode mexer nas aprovações.", 403);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Pedido inválido.", 400);
  const b = p.data;
  const result = b.op === "enviar" ? await requestUploads(b.types)
    : b.op === "criar" ? await createApproval(user, b.input)
    : b.op === "trocar" ? await replaceSlide(user, b.id, b.slideId, b.source)
    : b.op === "reenviar" ? await reopenApproval(user, b.id)
    : b.op === "encerrar" ? await closeApproval(user, b.id)
    : await deleteApproval(user, b.id);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

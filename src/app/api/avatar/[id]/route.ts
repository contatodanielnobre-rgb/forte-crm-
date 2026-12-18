import { getSession } from "@/lib/auth";
import { readAvatar } from "@/lib/avatar";

export const dynamic = "force-dynamic";

/** Foto de perfil de um usuário (só para quem está logado no CRM). */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return new Response("Não autorizado", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[\w-]{1,64}$/.test(id)) return new Response("Inválido", { status: 400 });
  try {
    const a = await readAvatar(id);
    if (!a) return new Response("Sem foto", { status: 404 });
    // a URL muda a cada nova foto (?v=), então o navegador pode guardar por bastante tempo
    return new Response(new Uint8Array(a.data), { headers: { "Content-Type": a.mimeType, "Cache-Control": "private, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Foto indisponível", { status: 404 });
  }
}

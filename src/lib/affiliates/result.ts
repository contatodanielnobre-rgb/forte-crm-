/**
 * Em produção o Next esconde a mensagem de erros lançados por server actions ("An error occurred in the Server Components render...").
 * As ações dos afiliados devolvem { error } e o navegador relança com a mensagem real (ver `unwrap`).
 */
export type ActionResult = { ok: true } | { error: string };

export async function run(fn: () => Promise<unknown>): Promise<ActionResult> {
  try { await fn(); return { ok: true }; }
  catch (e) {
    const err = e as Error & { digest?: string };
    if (typeof err?.digest === "string" && err.digest.startsWith("NEXT_")) throw e; // redirect/notFound seguem o fluxo normal
    const technical = !err?.message || /failed query|syntax|relation|column|ECONN|timeout/i.test(err.message);
    if (technical) console.error("[afiliados]", e);
    return { error: technical ? "Não foi possível concluir agora. Tente novamente em instantes." : err.message };
  }
}

/** Uso no cliente: transforma { error } em exceção com a mensagem certa (para ActionForm/ActionButton mostrarem no aviso). */
export function unwrap<A extends unknown[]>(fn: (...a: A) => Promise<ActionResult>) {
  return async (...a: A) => { const r = await fn(...a); if (r && "error" in r) throw new Error(r.error); };
}

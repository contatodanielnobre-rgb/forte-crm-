"use client";
import type { ApprovalInput } from "@/lib/approvals/team";

type Source = { from: "criador"; imageId: string } | { from: "envio"; path: string; width: number; height: number };
type Reply<T> = ({ ok: true } & T) | { ok: false; error: string };

async function call<T extends object = object>(body: object): Promise<Reply<T>> {
  try {
    const r = await fetch("/api/aprovacoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(75_000) });
    if (!r.headers.get("content-type")?.includes("json")) return { ok: false, error: r.redirected || r.status === 401 ? "Sessão expirada. Entre novamente." : "O servidor não respondeu direito. Tente de novo." };
    return (await r.json()) as Reply<T>;
  } catch { return { ok: false, error: "Sem resposta do servidor. Confira a internet, atualize a tela e veja se foi salvo antes de tentar de novo." }; }
}

export const requestUploads = (types: string[]) => call<{ files: { path: string; url: string }[] }>({ op: "enviar", types });
export const createApproval = (input: ApprovalInput) => call<{ id: string }>({ op: "criar", input });
export const replaceSlide = (id: string, slideId: string, source: Source) => call({ op: "trocar", id, slideId, source });
export const reopenApproval = (id: string) => call({ op: "reenviar", id });
export const closeApproval = (id: string) => call({ op: "encerrar", id });
export const deleteApproval = (id: string) => call({ op: "excluir", id });
export const setAuto = (on: boolean) => call({ op: "auto", on });
export const runAgent = (id: string) => call<{ started: number }>({ op: "ia", id });
export const reviseSlide = (id: string, revisionId: string, what: "refazer" | "descartar" | "aceitar", extra?: string) => call({ op: "ajuste", id, revisionId, what, extra });
export const testAgent = () => call<{ error?: string }>({ op: "testar-ia" });

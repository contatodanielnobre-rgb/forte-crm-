"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast";
import { canRefresh } from "@/lib/approvals/busy";

type Notif = { id: string; title: string; body: string | null; href: string | null; kind: string; readAt: Date | null; createdAt: Date };
type Data = { notifications: Notif[]; unread: number };

/** o mesmo aviso atualizado (voltou ao topo) conta como novo */
const mark = (n: { id: string; createdAt: Date | string }) => `${n.id}:${+new Date(n.createdAt)}`;

/** Confere os avisos de tempos em tempos (só com a aba à vista) e mostra na tela os que acabaram de chegar. */
export function NotificationWatcher({ initial, onData }: { initial: Notif[]; onData: (d: Data) => void }) {
  const { push } = useToast();
  const router = useRouter();
  const seen = React.useRef(new Set(initial.map(mark)));
  React.useEffect(() => { initial.forEach((n) => seen.current.add(mark(n))); }, [initial]);
  React.useEffect(() => {
    let alive = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch("/api/notificacoes", { cache: "no-store" }).catch(() => null);
      if (!r?.ok || !r.headers.get("content-type")?.includes("json")) return;
      const j = (await r.json()) as { notifications: (Omit<Notif, "createdAt" | "readAt"> & { createdAt: string; readAt: string | null })[]; unread: number };
      if (!alive) return;
      const list = j.notifications.map((n) => ({ ...n, createdAt: new Date(n.createdAt), readAt: n.readAt ? new Date(n.readAt) : null }));
      const fresh = list.filter((n) => !n.readAt && !seen.current.has(mark(n)));
      list.forEach((n) => seen.current.add(mark(n)));
      onData({ notifications: list, unread: j.unread });
      fresh.slice(0, 3).reverse().forEach((n) => push(n.title));
      // resposta de cliente: a tela de aprovações aberta se atualiza junto
      // só nas telas de aprovação, e nunca no meio de uma gravação
      if (window.location.pathname.startsWith("/aprovacoes") && canRefresh() && fresh.some((n) => n.href?.startsWith("/aprovacoes"))) router.refresh();
    };
    const id = window.setInterval(() => void check(), 20_000);
    const back = () => void check();
    document.addEventListener("visibilitychange", back);
    return () => { alive = false; window.clearInterval(id); document.removeEventListener("visibilitychange", back); };
  }, [onData, push, router]);
  return null;
}

"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { canRefresh } from "@/lib/approvals/busy";

/** Atualiza a tela sozinha enquanto há cliente para responder (só com a aba à vista). */
export function AutoRefresh({ active, seconds }: { active: boolean; seconds: number }) {
  const router = useRouter();
  React.useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => { if (document.visibilityState === "visible" && canRefresh()) router.refresh(); }, seconds * 1000);
    return () => window.clearInterval(id);
  }, [active, seconds, router]);
  return null;
}

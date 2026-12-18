"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Cloud, ExternalLink, Loader2 } from "lucide-react";
import { useToast } from "@/components/toast";
import { runDriveBackupNowAction } from "./claude-actions";

export function DriveBackupNow({ disabled }: { disabled?: boolean }) {
  const toast = useToast(); const router = useRouter();
  const [busy, start] = React.useTransition();
  const [url, setUrl] = React.useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-primary btn-sm" disabled={busy || disabled} onClick={() => start(async () => { try { setUrl(await runDriveBackupNowAction()); toast.push("Backup de todos os projetos concluído."); router.refresh(); } catch (e) { toast.push((e as Error).message, "error"); router.refresh(); } })}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}Fazer backup agora
      </button>
      {url && <a className="btn-ghost btn-sm" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Abrir no Drive</a>}
    </div>
  );
}

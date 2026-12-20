"use client";
import * as React from "react";
import { Cloud, Loader2, ExternalLink } from "lucide-react";
import { useToast } from "@/components/toast";
import { backupClientToDriveAction } from "./pastas-actions";

export function DriveBackupButton({ clientId }: { clientId: string }) {
  const toast = useToast();
  const [busy, start] = React.useTransition();
  const [url, setUrl] = React.useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => start(async () => { try { setUrl(await backupClientToDriveAction(clientId)); toast.push("Backup no Google Drive concluído."); } catch (e) { toast.push((e as Error).message, "error"); } })}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}Backup no Drive
      </button>
      {url && <a className="btn-ghost btn-sm" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Abrir no Drive</a>}
    </div>
  );
}

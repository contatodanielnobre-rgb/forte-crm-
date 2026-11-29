import Link from "next/link";
import { CheckCheck, ExternalLink, Film, Image as ImageIcon, Plus } from "lucide-react";
import { Badge, Empty } from "@/components/ui";
import { fmtDate, fmtRelative } from "@/lib/format";
import { listApprovals } from "@/lib/approvals/list";
import { MATERIAL_LABEL, STATUS_LABEL, STATUS_TONE, type ApprovalStatus } from "@/lib/approvals/shared";
import { cn } from "@/lib/utils";

const KINDS: [string, string][] = [["", "Tudo"], ["artes", "Artes"], ["video", "Vídeos"]];

/** histórico de artes e vídeos enviados para este cliente aprovar */
export async function TabApprovals({ clientId, tipo }: { clientId: string; tipo: string }) {
  const kind = tipo === "video" || tipo === "artes" ? tipo : "";
  const list = await listApprovals({ cliente: `id:${clientId}`, tipo: kind });
  const base = `/clientes/${clientId}?aba=aprovacoes`;
  const count = (s: ApprovalStatus) => list.filter((a) => a.status === s).length;
  return (
    <div className="space-y-4" data-testid="client-approvals">
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex rounded-xl bg-surface-2 p-1 text-sm">
          {KINDS.map(([k, label]) => <Link key={k} href={k ? `${base}&tipo=${k}` : base} className={cn("rounded-lg px-3 py-1.5 transition", kind === k ? "bg-surface font-medium shadow-sm" : "text-muted")} data-testid={`client-approvals-${k || "all"}`}>{label}</Link>)}
        </nav>
        <Badge tone="amber">{count("AGUARDANDO")} aguardando</Badge><Badge tone="red">{count("AJUSTES")} com ajuste</Badge><Badge tone="green">{count("APROVADO")} aprovados</Badge>
        <div className="ml-auto flex gap-2">
          <Link href={`/aprovacoes?cliente=${encodeURIComponent(`id:${clientId}`)}&ver=lista`} className="btn-ghost btn-sm"><ExternalLink size={14} />Ver em Aprovações</Link>
          <Link href={`/aprovacoes/nova?cliente=${clientId}`} className="btn-primary btn-sm" data-testid="client-approval-new"><Plus size={14} />Enviar para aprovação</Link>
        </div>
      </div>
      <div className="card">
        {!list.length ? <Empty icon={CheckCheck} title={kind ? "Nada deste tipo enviado ainda" : "Nenhum material enviado para este cliente"} hint="Envie artes ou vídeos para o cliente aprovar pelo link: o histórico fica guardado aqui." /> : (
          <ul className="divide-y divide-line">
            {list.map((a) => {
              const state = a.status as ApprovalStatus, expired = state === "AGUARDANDO" && a.expiresAt.getTime() < Date.now();
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-3 p-4" data-testid="client-approval-row" data-material={a.material}>
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", a.material === "ARTES" ? "bg-surface-2 text-muted" : "bg-brand/10 text-brand")}>{a.material === "ARTES" ? <ImageIcon size={18} /> : <Film size={18} />}</span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/aprovacoes/${a.id}`} className="font-medium hover:text-brand">{a.title}</Link>
                    <p className="text-xs text-muted">{MATERIAL_LABEL[a.material]}{a.arts ? ` · ${a.arts} ${a.arts === 1 ? "arte" : "artes"}` : ""}{a.videos ? ` · ${a.videos} ${a.videos === 1 ? "vídeo" : "vídeos"}` : ""} · enviado em {fmtDate(a.createdAt)}{a.respondedAt ? ` · respondido ${fmtRelative(a.respondedAt)}` : ""}</p>
                  </div>
                  <Badge tone={expired ? "gray" : STATUS_TONE[state]}>{expired ? "Prazo vencido" : STATUS_LABEL[state]}</Badge>
                  <Link href={`/aprovacoes/${a.id}`} className="btn-secondary btn-sm">Abrir</Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

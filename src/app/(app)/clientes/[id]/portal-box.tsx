"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Loader2, MessageCircle, RefreshCw, Power } from "lucide-react";
import { useToast } from "@/components/toast";
import { getPortalLink, regeneratePortalLink, disablePortalLink } from "../actions";

/** Link do Portal do cliente: cria na primeira vez, copia, envia pelo WhatsApp, troca ou desativa. */
export function PortalBox({ clientId, initialPath, clientName, whatsapp }: { clientId: string; initialPath: string | null; clientName: string; whatsapp: string | null }) {
  const toast = useToast(); const router = useRouter();
  const [path, setPath] = React.useState(initialPath);
  const [busy, start] = React.useTransition();
  const [origin, setOrigin] = React.useState("");
  React.useEffect(() => setOrigin(window.location.origin), []);
  const url = path ? `${origin}${path}` : "";
  const run = (fn: () => Promise<string | void>, ok?: string) => start(async () => {
    try { const r = await fn(); setPath(typeof r === "string" ? r : null); if (ok) toast.push(ok); router.refresh(); } catch (e) { toast.push((e as Error).message, "error"); }
  });
  const copy = () => navigator.clipboard?.writeText(url).then(() => toast.push("Link copiado!"), () => toast.push("Não foi possível copiar. Selecione e copie o link.", "error"));
  const msg = encodeURIComponent(`Olá, ${clientName.split(" ")[0]}! Este é o seu Portal do cliente da Forte Company. Nele você acompanha o andamento do projeto, aprova conteúdos, vê os relatórios e as parcelas: ${url}`);
  const wa = whatsapp ? `https://wa.me/55${whatsapp.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")}?text=${msg}` : `https://wa.me/?text=${msg}`;

  if (!path) return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Uma página só para o cliente acompanhar o projeto: andamento da jornada, aprovações de conteúdo, reuniões, relatórios entregues e parcelas. Não precisa de senha: quem tem o link vê.</p>
      <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => run(() => getPortalLink(clientId), "Link criado.")}>{busy ? <Loader2 size={14} className="animate-spin" /> : null}Criar link do portal</button>
    </div>
  );
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Envie este link para o cliente. Ele mostra andamento, aprovações, reuniões, relatórios e parcelas.</p>
      <input readOnly value={url} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} data-testid="portal-url" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary btn-sm" onClick={copy}><Copy size={14} />Copiar link</button>
        <a className="btn-secondary btn-sm" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} />Enviar no WhatsApp</a>
        <a className="btn-secondary btn-sm" href={path} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Abrir</a>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => { if (confirm("Trocar o link? O link antigo para de funcionar.")) run(() => regeneratePortalLink(clientId), "Novo link criado."); }}><RefreshCw size={14} />Trocar link</button>
        <button type="button" className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => { if (confirm("Desativar o portal deste cliente?")) run(() => disablePortalLink(clientId), "Portal desativado."); }}><Power size={14} />Desativar</button>
      </div>
    </div>
  );
}

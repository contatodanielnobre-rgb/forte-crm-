import { CalendarCheck2, CalendarX2 } from "lucide-react";

const MSG: Record<string, { text: string; ok: boolean }> = {
  conectado: { text: "Google Agenda conectado. Novos compromissos vão para a sua agenda.", ok: true },
  desconectado: { text: "Google Agenda desconectado.", ok: true },
  cancelado: { text: "Conexão com o Google cancelada.", ok: false },
  "sem-permissao": { text: "Para sincronizar, marque a permissão de eventos da agenda na tela do Google.", ok: false },
  expirado: { text: "O pedido de conexão expirou. Tente de novo.", ok: false },
  "nao-configurado": { text: "Integração com o Google ainda não configurada (faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET).", ok: false },
  erro: { text: "Não foi possível conectar ao Google. Tente de novo.", ok: false },
};

/** Status da conexão do Google Agenda do usuário logado (servidor). */
export function GoogleConnect({ email, configured, status }: { email: string | null; configured: boolean; status?: string }) {
  const msg = status ? MSG[status] : undefined;
  return (
    <div className="flex flex-col items-end gap-1">
      {email ? (
        <form action="/api/google/disconnect" method="post" className="flex items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 text-muted"><CalendarCheck2 size={15} className="text-emerald-500" /> Google Agenda: <span className="text-fg">{email}</span></span>
          <button type="submit" className="btn-ghost btn-sm">Desconectar</button>
        </form>
      ) : configured ? (
        <a href="/api/google/connect" className="btn-secondary btn-sm"><CalendarX2 size={14} /> Conectar Google Agenda</a>
      ) : null}
      {msg && <p className={msg.ok ? "text-xs text-emerald-500" : "text-xs text-red-500"}>{msg.text}</p>}
    </div>
  );
}

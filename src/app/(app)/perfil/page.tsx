import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Field, SubmitButton, Avatar, Badge } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { CalendarDays } from "lucide-react";
import { googleConfigured } from "@/lib/google/calendar";
import { disconnectGoogle, resyncGoogle } from "./google-actions";
import { ROLE_LABEL } from "@/lib/permissions";
import { updateProfile } from "../configuracoes/actions";

export const metadata = { title: "Meu perfil" };
export const dynamic = "force-dynamic";

const GOOGLE_MSG: Record<string, { tone: "green" | "amber" | "red"; text: string }> = {
  ok: { tone: "green", text: "Google Agenda conectado. Seus próximos compromissos já foram enviados." },
  cancelado: { tone: "amber", text: "Conexão cancelada no Google." },
  "nao-configurado": { tone: "amber", text: "A integração com o Google ainda não foi configurada pelo administrador (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)." },
  erro: { tone: "red", text: "Não foi possível conectar ao Google." },
};

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ google?: string; msg?: string }> }) {
  const s = await requireUser();
  const sp = await searchParams;
  const [u] = await db.select().from(t.users).where(eq(t.users.id, s.id));
  const gAcc = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, s.id) });
  const gReady = googleConfigured();
  const gMsg = sp.google ? GOOGLE_MSG[sp.google] : undefined;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Meu perfil" />
      <div className="card p-5">
        <div className="flex items-center gap-4 mb-5"><Avatar name={u.name} src={u.avatarUrl} size={64} /><div><p className="font-semibold text-lg">{u.name}</p><p className="text-sm text-muted">{u.email}</p><Badge tone="brand" className="mt-1">{ROLE_LABEL[u.role]}</Badge></div></div>
        <ActionForm action={updateProfile} success="Perfil atualizado." className="grid sm:grid-cols-2 gap-4">
          <Field label="Nome"><input name="name" className="input" defaultValue={u.name} required /></Field>
          <Field label="Telefone"><input name="phone" className="input" defaultValue={u.phone ?? ""} /></Field>
          <Field label="Foto de perfil" className="sm:col-span-2"><input type="file" name="avatar" accept="image/*" className="text-sm" /></Field>
          <div className="sm:col-span-2 border-t border-line pt-4"><p className="text-sm font-medium mb-3">Alterar senha</p><div className="grid sm:grid-cols-2 gap-4"><Field label="Senha atual"><input name="currentPassword" type="password" className="input" autoComplete="current-password" /></Field><Field label="Nova senha"><input name="newPassword" type="password" className="input" minLength={8} placeholder="Mín. 8, com letras e números" autoComplete="new-password" /></Field></div></div>
          <div className="sm:col-span-2 flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
        </ActionForm>
      </div>

      <div className="card p-5 mt-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl grid place-items-center bg-blue-500/10 text-blue-500 shrink-0"><CalendarDays size={20} /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap"><p className="font-semibold">Google Agenda</p>{gAcc ? <Badge tone={gAcc.lastError ? "amber" : "green"}>{gAcc.lastError ? "Reconectar" : "Conectado"}</Badge> : <Badge>Desconectado</Badge>}</div>
            <p className="text-sm text-muted mt-1">Os compromissos em que você é responsável no FORTE CRM vão automaticamente para a sua agenda do Google, com link do Google Meet quando o compromisso não tiver link. Alterações feitas no Google não voltam para o CRM. A mesma conexão libera o backup das pastas dos projetos no Google Drive (o CRM só mexe na pasta que ele mesmo cria).</p>
            {gMsg && <p className={`text-sm mt-2 ${gMsg.tone === "green" ? "text-emerald-500" : gMsg.tone === "amber" ? "text-amber-500" : "text-red-500"}`}>{gMsg.text}{sp.google === "erro" && sp.msg ? ` (${sp.msg})` : ""}</p>}
            {gAcc && <p className="text-sm mt-2">Conta: <span className="font-medium">{gAcc.email}</span></p>}
            {gAcc?.lastError && <p className="text-sm text-amber-500 mt-1">{gAcc.lastError}</p>}
            <div className="flex gap-2 mt-4 flex-wrap">
              {!gReady && !gAcc ? <p className="text-xs text-muted">Aguardando o administrador cadastrar GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel.</p>
                : gAcc ? <>
                  <a href="/api/google/connect" className="btn-secondary btn-sm">Trocar conta / reconectar</a>
                  <ActionButton action={resyncGoogle} success="Compromissos futuros reenviados ao Google.">Reenviar compromissos</ActionButton>
                  <ActionButton action={disconnectGoogle} confirm="Desconectar o Google Agenda? Os eventos já criados continuam na sua agenda." success="Google Agenda desconectado.">Desconectar</ActionButton>
                </> : <a href="/api/google/connect" className="btn-primary btn-sm">Conectar Google Agenda</a>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

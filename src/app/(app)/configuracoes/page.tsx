import Link from "next/link";
import { asc } from "drizzle-orm";
import { Building2, Target, Users, KanbanSquare, Trophy, ListChecks, Database, Trash2, KeyRound, Landmark, Plug, ArrowUp, ArrowDown, Pencil, Plus, BadgeDollarSign, Inbox, RefreshCw } from "lucide-react";
import { db, t } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Field, SubmitButton, Badge, Avatar } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { ModalButton, CloseOnDone } from "@/components/modal-button";
import { getSetting } from "@/lib/bootstrap";
import { demoStats } from "@/lib/demo";
import { ROLE_LABEL } from "@/lib/permissions";
import { JOURNEY_STEPS, DEFAULT_STEP_DAYS } from "@/lib/services/journey";
import { cn } from "@/lib/utils";
import { getBillingSettings } from "@/lib/services/billing";
import { cloudConfigured } from "@/lib/chat/cloud-api";
import { getIntakeSettings } from "@/lib/services/lead-intake";
import { CopyField } from "./lead-intake";
import { saveCompany, saveGoals, createUser, updateUser, addListItem, removeListItem, toggleTypeCommercial, saveStage, moveStage, deleteStage, saveScoring, loadDemo, clearDemo, changeMyPassword, saveBank, saveBilling, rotateIntakeKey, saveIntakeDistribution } from "./actions";
import { disconnectPaperAction, savePaperFile } from "./paper-actions";
import { PaperDiagnostic } from "./paper-diagnostic";
import { savePhantomConfig, savePhantomAgents, syncPhantomNow, rotatePhantomSecret, disconnectPhantom } from "./phantom-actions";
import { getPhantomSettings, listAgents, maskKey, type PhantomAgent } from "@/lib/phantombuster/client";
import { paperStatus } from "@/lib/paper/client";
import { fmtDate, fmtDateTime } from "@/lib/format";

export const metadata = { title: "Configurações" };
export const dynamic = "force-dynamic";
const SECTIONS = [["empresa", "Empresa", Building2], ["metas", "Metas e prazos", Target], ["equipe", "Equipe e permissões", Users], ["pipeline", "Pipeline", KanbanSquare], ["pontuacao", "Pontuação", Trophy], ["listas", "Listas e tipos", ListChecks], ["seguranca", "Senha e dados bancários", KeyRound], ["integracoes", "Integrações", Plug], ["entrada", "Entrada de leads", Inbox], ["cobranca", "Cobrança automática", BadgeDollarSign], ["demo", "Dados de demonstração", Database]] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ s?: string; paper?: string; msg?: string }> }) {
  await requirePage("settings.manage");
  const { s = "empresa", paper: paperFlag, msg } = await searchParams;
  const paper = s === "integracoes" ? await paperStatus() : null;
  const bank = await getSetting<Record<string, string>>("bank", {});
  const [company, goals, journey, users, stages, rules, sources, loss, cats, types, demo] = await Promise.all([
    getSetting<Record<string, string>>("company", { name: "Forte Company" }), getSetting<{ monthly: number }>("goals", { monthly: 0 }), getSetting<{ stepDays: Record<string, number> }>("journey", { stepDays: {} }),
    db.select().from(t.users).orderBy(asc(t.users.name)), db.select().from(t.pipelineStages).orderBy(asc(t.pipelineStages.order)), db.select().from(t.scoringRules),
    db.select().from(t.leadSources).orderBy(asc(t.leadSources.name)), db.select().from(t.lossReasons).orderBy(asc(t.lossReasons.name)), db.select().from(t.financeCategories).orderBy(asc(t.financeCategories.name)), db.select().from(t.appointmentTypes).orderBy(asc(t.appointmentTypes.name)), demoStats(),
  ]);

  const UserForm = ({ u }: { u?: (typeof users)[number] }) => (
    <CloseOnDone action={u ? updateUser.bind(null, u.id) : createUser} success={u ? "Usuário atualizado." : "Usuário criado."} className="grid sm:grid-cols-2 gap-3">
      <Field label="Nome" className="sm:col-span-2"><input name="name" className="input" defaultValue={u?.name} required /></Field>
      <Field label="E-mail"><input name="email" type="email" className="input" defaultValue={u?.email} required /></Field>
      <Field label="Telefone"><input name="phone" className="input" defaultValue={u?.phone ?? ""} /></Field>
      <Field label="Perfil de acesso"><select name="role" className="input" defaultValue={u?.role ?? "COMERCIAL"}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Meta mensal individual (R$)" hint="0 = usa a meta global"><input name="monthlyGoal" type="number" step="0.01" className="input" defaultValue={u ? Number(u.monthlyGoal) : 0} /></Field>
      <Field label={u ? "Nova senha (opcional)" : "Senha inicial"}><input name="password" type="password" className="input" minLength={8} placeholder="Mín. 8, com letras e números" required={!u} autoComplete="new-password" /></Field>
      {u && <Field label="Situação"><select name="active" className="input" defaultValue={u.active ? "on" : "off"}><option value="on">Ativo</option><option value="off">Inativo (sem acesso)</option></select></Field>}
      <div className="sm:col-span-2 flex justify-end"><SubmitButton>{u ? "Salvar" : "Criar usuário"}</SubmitButton></div>
    </CloseOnDone>
  );
  const SimpleList = ({ title, kind, items }: { title: string; kind: "sources" | "loss" | "categories"; items: { id: string; name: string }[] }) => (
    <div className="card p-4"><p className="font-medium mb-3">{title}</p>
      <ul className="flex flex-wrap gap-2 mb-3">{items.map((i) => <li key={i.id} className="badge bg-surface-2 border-line gap-2 py-1">{i.name}<ActionButton className="text-muted hover:text-red-500" confirm={`Remover "${i.name}"?`} action={removeListItem.bind(null, kind, i.id)}><Trash2 size={11} /></ActionButton></li>)}</ul>
      <ActionForm action={addListItem.bind(null, kind)} reset success="Adicionado." className="flex gap-2"><input name="name" className="input h-9" placeholder="Novo item..." required /><SubmitButton className="btn-secondary btn-sm h-9"><Plus size={14} /></SubmitButton></ActionForm>
    </div>
  );

  return (
    <div>
      <PageHeader title="Configurações" subtitle="Personalização do FORTE CRM — somente administradores" />
      <div className="grid lg:grid-cols-[240px_1fr] gap-5">
        <nav className="card p-2 h-fit">{SECTIONS.map(([k, l, I]) => <Link key={k} href={`?s=${k}`} className={cn("flex items-center gap-2 px-3 py-2 rounded-xl text-sm", s === k ? "bg-brand/10 text-brand font-medium" : "text-muted hover:text-fg hover:bg-surface-2")}><I size={16} />{l}</Link>)}</nav>
        <div className="space-y-5">
          {s === "entrada" && <LeadIntakeSection />}
          {s === "cobranca" && <BillingSection />}
          {s === "seguranca" && <>
            <div className="card p-5"><p className="font-medium mb-1 flex items-center gap-2"><KeyRound size={16} className="text-brand" /> Nova senha</p><p className="text-sm text-muted mb-4">Troque a senha do seu acesso ao FORTE CRM.</p>
              <ActionForm action={changeMyPassword} reset success="Senha alterada com sucesso." className="grid sm:grid-cols-3 gap-4">
                <Field label="Senha atual"><input name="currentPassword" type="password" className="input" autoComplete="current-password" required /></Field>
                <Field label="Nova senha"><input name="newPassword" type="password" minLength={8} placeholder="Mín. 8, com letras e números" className="input" autoComplete="new-password" required /></Field>
                <Field label="Repita a nova senha"><input name="confirmPassword" type="password" minLength={8} placeholder="Mín. 8, com letras e números" className="input" autoComplete="new-password" required /></Field>
                <div className="sm:col-span-3 flex justify-end"><SubmitButton>Alterar senha</SubmitButton></div>
              </ActionForm></div>
            <div className="card p-5"><p className="font-medium mb-1 flex items-center gap-2"><Landmark size={16} className="text-brand" /> Dados bancários da empresa</p><p className="text-sm text-muted mb-4">Conta onde a Forte Company recebe os pagamentos dos clientes.</p>
              <ActionForm action={saveBank} success="Dados bancários salvos." className="grid sm:grid-cols-3 gap-4">
                <Field label="Tipo de chave Pix"><select name="pixType" className="input" defaultValue={bank.pixType ?? ""}><option value="">—</option><option value="cnpj">CNPJ</option><option value="cpf">CPF</option><option value="email">E-mail</option><option value="telefone">Telefone</option><option value="aleatoria">Aleatória</option></select></Field>
                <Field label="Chave Pix" className="sm:col-span-2"><input name="pixKey" className="input" defaultValue={bank.pixKey ?? ""} /></Field>
                <Field label="Banco"><input name="bankName" className="input" defaultValue={bank.bankName ?? ""} /></Field>
                <Field label="Agência"><input name="bankAgency" className="input" defaultValue={bank.bankAgency ?? ""} /></Field>
                <Field label="Conta"><input name="bankAccount" className="input" defaultValue={bank.bankAccount ?? ""} /></Field>
                <Field label="Tipo de conta"><select name="accountType" className="input" defaultValue={bank.accountType ?? ""}><option value="">—</option><option value="corrente">Corrente</option><option value="poupanca">Poupança</option><option value="pagamento">Pagamento</option></select></Field>
                <Field label="Titular"><input name="holderName" className="input" defaultValue={bank.holderName ?? company.name} /></Field>
                <Field label="CPF/CNPJ do titular"><input name="holderDocument" className="input" defaultValue={bank.holderDocument ?? company.cnpj ?? ""} /></Field>
                <div className="sm:col-span-3 flex justify-end"><SubmitButton>Salvar dados bancários</SubmitButton></div>
              </ActionForm></div>
          </>}
          {s === "integracoes" && paper && <div className="card p-5 space-y-4" data-testid="paper-card">
            <div><p className="font-medium flex items-center gap-2 flex-wrap"><Plug size={16} className="text-brand" /> Paper (paper.design) {paper.connected ? <Badge tone={paper.lastError ? "amber" : "green"}>{paper.lastError ? "Reconectar" : "Conectado"}</Badge> : <Badge>Desconectado</Badge>}</p>
              <p className="text-sm text-muted mt-1">Liga a conta da Forte no Paper ao CRM. Com ela conectada, em <b>Aprovações → Nova aprovação → Do Paper</b> a equipe escolhe os artboards e eles entram no rascunho da aprovação já em PNG. Nada é enviado ao cliente sem alguém gerar e mandar o link.</p></div>
            {paperFlag === "ok" && <p className="rounded-xl bg-green-500/10 p-3 text-sm text-green-700 dark:text-green-400">Paper conectado.</p>}
            {paperFlag === "cancelado" && <p className="rounded-xl bg-amber-500/10 p-3 text-sm">Conexão cancelada no Paper.</p>}
            {paperFlag === "erro" && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600">Não foi possível conectar ao Paper{msg ? `: ${msg}` : "."}</p>}
            {paper.lastError && <p className="rounded-xl bg-amber-500/10 p-3 text-sm">{paper.lastError}</p>}
            {paper.connected ? <>
              <p className="text-sm">{paper.email ? <>Conta: <b>{paper.email}</b> · </> : null}{paper.connectedAt ? `conectado em ${fmtDate(paper.connectedAt)}` : null}</p>
              <ActionForm action={savePaperFile} success="Arquivo salvo." className="flex flex-col sm:flex-row gap-2 sm:items-end">
                <Field label="Arquivo do Paper (opcional)" hint="Cole o link do arquivo de artes. Sem ele, o CRM usa o arquivo aberto por último na conta." className="flex-1"><input name="fileRef" className="input" defaultValue={paper.fileRef ?? ""} placeholder="Link ou nome do arquivo no Paper" /></Field>
                <SubmitButton className="btn-secondary">Salvar</SubmitButton>
              </ActionForm>
              <div className="flex flex-wrap items-start gap-2"><PaperDiagnostic /><a href="/api/paper/connect" className="btn-secondary btn-sm">Reconectar</a><ActionButton action={disconnectPaperAction} confirm="Desconectar o Paper do CRM? As artes já importadas continuam nas aprovações." success="Paper desconectado.">Desconectar</ActionButton></div>
            </> : <a href="/api/paper/connect" className="btn-primary btn-sm w-fit">Conectar Paper</a>}
          </div>}

          {s === "integracoes" && <PhantomSection users={users.filter((u) => u.active && !u.isDemo)} />}

          {s === "empresa" && <div className="card p-5"><p className="font-medium mb-4">Dados da empresa</p>
            <ActionForm action={saveCompany} success="Dados salvos." className="grid sm:grid-cols-2 gap-4">
              <Field label="Nome"><input name="name" className="input" defaultValue={company.name} /></Field><Field label="Slogan"><input name="tagline" className="input" defaultValue={company.tagline ?? ""} /></Field>
              <Field label="CNPJ"><input name="cnpj" className="input" defaultValue={company.cnpj ?? ""} /></Field><Field label="Telefone"><input name="phone" className="input" defaultValue={company.phone ?? ""} /></Field>
              <Field label="E-mail"><input name="email" type="email" className="input" defaultValue={company.email ?? ""} /></Field><Field label="Endereço"><input name="address" className="input" defaultValue={company.address ?? ""} /></Field>
              <div className="sm:col-span-2 flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
            </ActionForm></div>}

          {s === "metas" && <div className="card p-5"><p className="font-medium mb-1">Metas comerciais e prazos da jornada</p><p className="text-sm text-muted mb-4">A meta global vale para quem não tem meta individual. Os prazos definem quando uma etapa da jornada passa a contar como atrasada (dias após o fechamento).</p>
            <ActionForm action={saveGoals} success="Metas salvas." className="space-y-5">
              <Field label="Meta mensal global (R$)"><input name="monthly" type="number" step="0.01" className="input max-w-xs" defaultValue={goals.monthly} /></Field>
              <div><p className="label">Metas individuais (R$ / mês)</p><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{users.filter((u) => u.active && u.role !== "OPERACIONAL").map((u) => <div key={u.id} className="flex items-center gap-2"><Avatar name={u.name} src={u.avatarUrl} size={26} /><span className="text-sm flex-1 truncate">{u.name}</span><input name={`goal_${u.id}`} type="number" step="0.01" className="input h-9 w-32" defaultValue={Number(u.monthlyGoal)} /></div>)}</div></div>
              <div><p className="label">Prazos das etapas (dias após fechamento)</p><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{JOURNEY_STEPS.filter((x) => !x.recurring).map((x) => <Field key={x.key} label={x.label}><input name={`d_${x.key}`} type="number" min={0} className="input" defaultValue={journey.stepDays?.[x.key] ?? DEFAULT_STEP_DAYS[x.key] ?? 7} /></Field>)}</div></div>
              <div className="flex justify-end"><SubmitButton>Salvar metas</SubmitButton></div>
            </ActionForm></div>}

          {s === "equipe" && <div className="card"><div className="flex items-center justify-between p-4 border-b border-line"><div><p className="font-medium">Equipe</p><p className="text-xs text-muted">Administrador: acesso total · Gestor: acompanha equipe, pipeline e indicadores · Comercial: seus leads, pipeline e desempenho · Operacional: clientes atribuídos, entregas e reuniões</p></div><ModalButton label="Novo usuário" title="Novo usuário" className="btn-primary btn-sm" icon={<Plus size={14} />}><UserForm /></ModalButton></div>
            <table className="table"><thead><tr><th>Usuário</th><th>Perfil</th><th>Meta</th><th>Status</th><th></th></tr></thead><tbody>{users.map((u) => <tr key={u.id}><td><span className="flex items-center gap-2"><Avatar name={u.name} src={u.avatarUrl} size={28} /><span><span className="font-medium">{u.name}</span>{u.isDemo && <Badge tone="amber" className="ml-2">demo</Badge>}<span className="block text-xs text-muted">{u.email}</span></span></span></td><td><Badge tone={u.role === "ADMIN" ? "brand" : u.role === "GESTOR" ? "purple" : u.role === "COMERCIAL" ? "blue" : "gray"}>{ROLE_LABEL[u.role]}</Badge></td><td className="tabular-nums">{Number(u.monthlyGoal) ? `R$ ${Number(u.monthlyGoal).toLocaleString("pt-BR")}` : <span className="text-muted">global</span>}</td><td>{u.active ? <Badge tone="green">Ativo</Badge> : <Badge tone="red">Inativo</Badge>}</td><td className="text-right"><ModalButton label="Editar" title={`Editar ${u.name}`} className="btn-secondary btn-sm" icon={<Pencil size={13} />}><UserForm u={u} /></ModalButton></td></tr>)}</tbody></table></div>}

          {s === "pipeline" && <div className="card"><div className="flex items-center justify-between p-4 border-b border-line"><div><p className="font-medium">Etapas do pipeline</p><p className="text-xs text-muted">“Venda Fechada” e “Perdido” são fixas no fim e disparam as automações.</p></div><ModalButton label="Nova etapa" title="Nova etapa" className="btn-primary btn-sm" icon={<Plus size={14} />} size="sm"><CloseOnDone action={saveStage.bind(null, null)} success="Etapa criada." className="space-y-3"><Field label="Nome"><input name="name" className="input" required /></Field><Field label="Cor"><input name="color" type="color" className="input h-10 w-20 p-1" defaultValue="#3B82F6" /></Field><div className="flex justify-end"><SubmitButton>Criar</SubmitButton></div></CloseOnDone></ModalButton></div>
            <ul className="divide-y divide-line">{stages.map((st, i) => <li key={st.id} className="p-3 flex items-center gap-3"><span className="w-3 h-3 rounded-full" style={{ background: st.color }} /><span className="text-sm font-medium flex-1">{st.order}. {st.name} {st.isDefault && <Badge className="ml-1">entrada</Badge>}{st.isWon && <Badge tone="green" className="ml-1">ganho</Badge>}{st.isLost && <Badge tone="red" className="ml-1">perda</Badge>}</span>
              {!st.isWon && !st.isLost && <><ActionButton className="btn-ghost btn-icon h-8 w-8" action={moveStage.bind(null, st.id, -1)}><ArrowUp size={14} /></ActionButton><ActionButton className="btn-ghost btn-icon h-8 w-8" action={moveStage.bind(null, st.id, 1)}><ArrowDown size={14} /></ActionButton></>}
              <ModalButton label="" title="Editar etapa" className="btn-ghost btn-icon h-8 w-8" icon={<Pencil size={14} />} size="sm"><CloseOnDone action={saveStage.bind(null, st.id)} success="Etapa salva." className="space-y-3"><Field label="Nome"><input name="name" className="input" defaultValue={st.name} required /></Field><Field label="Cor"><input name="color" type="color" className="input h-10 w-20 p-1" defaultValue={st.color} /></Field><div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div></CloseOnDone></ModalButton>
              {!st.isWon && !st.isLost && !st.isDefault && <ActionButton className="btn-ghost btn-icon h-8 w-8 text-muted hover:text-red-500" confirm={`Excluir etapa "${st.name}"?`} action={deleteStage.bind(null, st.id)}><Trash2 size={14} /></ActionButton>}{i < 0 && null}</li>)}</ul></div>}

          {s === "pontuacao" && <div className="card p-5"><p className="font-medium mb-1">Sistema de pontuação</p><p className="text-sm text-muted mb-4">Pontos contam apenas por ações registradas e verificáveis no sistema. Alterações valem para novos registros.</p>
            <ActionForm action={saveScoring} success="Pontuação salva." className="space-y-3">{rules.map((r) => <div key={r.key} className="flex items-center gap-3"><div className="flex-1"><p className="text-sm font-medium">{r.label}</p><p className="text-xs text-muted">{r.description}</p></div><input name={`pts_${r.key}`} type="number" min={0} className="input w-28" defaultValue={r.points} /><span className="text-xs text-muted w-8">pts</span></div>)}<div className="flex justify-end pt-2"><SubmitButton>Salvar pontuação</SubmitButton></div></ActionForm></div>}

          {s === "listas" && <div className="grid md:grid-cols-2 gap-5">
            <SimpleList title="Origens de lead" kind="sources" items={sources} /><SimpleList title="Motivos de perda" kind="loss" items={loss} /><SimpleList title="Categorias financeiras / serviços" kind="categories" items={cats} />
            <div className="card p-4"><p className="font-medium mb-3">Tipos de reunião</p>
              <ul className="space-y-2 mb-3">{types.map((x) => <li key={x.id} className="flex items-center gap-2 text-sm"><span className="w-3 h-3 rounded-full" style={{ background: x.color }} /><span className="flex-1">{x.name}</span><ActionButton className={cn("btn-sm", x.isCommercial ? "btn-primary" : "btn-secondary")} action={toggleTypeCommercial.bind(null, x.id, !x.isCommercial)}>{x.isCommercial ? "Pontua no ranking" : "Não pontua"}</ActionButton><ActionButton className="text-muted hover:text-red-500" confirm={`Remover "${x.name}"?`} action={removeListItem.bind(null, "types", x.id)}><Trash2 size={13} /></ActionButton></li>)}</ul>
              <ActionForm action={addListItem.bind(null, "types")} reset success="Tipo adicionado." className="flex gap-2 items-center"><input name="name" className="input h-9" placeholder="Novo tipo..." required /><input name="color" type="color" className="input h-9 w-12 p-1" defaultValue="#3B82F6" /><label className="text-xs text-muted flex items-center gap-1 whitespace-nowrap"><input type="checkbox" name="isCommercial" /> comercial</label><SubmitButton className="btn-secondary btn-sm h-9"><Plus size={14} /></SubmitButton></ActionForm>
            </div>
          </div>}

          {s === "demo" && <div className="card p-5 space-y-4"><div><p className="font-medium">Dados de demonstração</p><p className="text-sm text-muted">Registros fictícios para você conhecer o sistema. Todos são marcados com a etiqueta <Badge tone="amber">demo</Badge> e nunca se misturam com dados reais: usuários, leads, clientes e compromissos demo podem ser removidos de uma vez.</p></div>
            <div className="rounded-xl bg-surface-2 p-4 text-sm grid grid-cols-3 gap-3 text-center"><div><p className="text-2xl font-semibold">{demo.users}</p><p className="text-xs text-muted">usuários demo</p></div><div><p className="text-2xl font-semibold">{demo.leads}</p><p className="text-xs text-muted">leads demo</p></div><div><p className="text-2xl font-semibold">{demo.clients}</p><p className="text-xs text-muted">clientes demo</p></div></div>
            <div className="flex flex-wrap gap-2">{!demo.hasDemo && <ActionButton className="btn-primary" action={loadDemo} success="Dados de demonstração carregados.">Carregar dados de demonstração</ActionButton>}{demo.hasDemo && <ActionButton className="btn-danger" confirm="Remover TODOS os dados de demonstração? Dados reais não são afetados." action={clearDemo} success="Dados de demonstração removidos."><Trash2 size={14} /> Remover dados de demonstração</ActionButton>}</div>
            <p className="text-xs text-muted">Usuários demo entram com a senha <code>demo1234</code> (ex.: rafael.demo@fortecompany.com.br — Comercial; marina.demo@… — Gestor; camila.demo@… — Operacional).</p></div>}
        </div>
      </div>
    </div>
  );
}

async function BillingSection() {
  const b = await getBillingSettings();
  const wa = cloudConfigured();
  return (
    <div className="card p-5">
      <p className="font-medium">Cobrança automática</p>
      <p className="text-sm text-muted mb-4">Todo dia de manhã o CRM confere as parcelas e lembra o cliente 3 dias antes, no dia do vencimento, 1 dia e 7 dias depois. {wa && b.template ? "O lembrete vai direto pelo WhatsApp oficial." : "Enquanto o WhatsApp oficial não estiver ligado, o responsável recebe um aviso e cobra com um clique no botão \"Cobrar\" do Financeiro do cliente (a mensagem já vai pronta, com o Pix)."}</p>
      <ActionForm action={saveBilling} success="Configurações de cobrança salvas." className="grid sm:grid-cols-2 gap-4">
        <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={b.enabled} /> Lembretes automáticos ligados</label>
        <Field label="Chave Pix da empresa" hint="CNPJ, e-mail, celular ou chave aleatória. Se ficar vazio, usa a chave Pix em Senha e dados bancários."><input name="pixKey" className="input" defaultValue={b.pixKey} placeholder="00.000.000/0001-00" /></Field>
        <Field label="Nome do recebedor (como no banco)"><input name="pixName" className="input" maxLength={25} defaultValue={b.pixName} /></Field>
        <Field label="Cidade do recebedor"><input name="pixCity" className="input" maxLength={15} defaultValue={b.pixCity} /></Field>
        <div />
        <Field label="Template do WhatsApp (nome)" hint={wa ? "Nome do template aprovado na Meta, categoria Utilidade, com 5 variáveis: nome, parcela, valor, quando vence e link do portal." : "Só funciona depois que o WhatsApp oficial for ligado."}><input name="template" className="input" defaultValue={b.template} placeholder="lembrete_parcela" /></Field>
        <Field label="Idioma do template"><input name="templateLang" className="input" defaultValue={b.templateLang} /></Field>
        <div className="sm:col-span-2 rounded-xl bg-surface-2 p-3 text-xs text-muted">Texto sugerido para criar o template na Meta: <i>Olá, {"{{1}}"}! A {"{{2}}"} de {"{{3}}"} {"{{4}}"}. Você pode pagar pelo Pix e acompanhar suas parcelas em: {"{{5}}"}</i></div>
        <div className="sm:col-span-2 flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
      </ActionForm>
    </div>
  );
}

async function PhantomSection({ users }: { users: { id: string; name: string }[] }) {
  const cfg = await getPhantomSettings();
  let agents: PhantomAgent[] = []; let agentsError = "";
  if (cfg.apiKey) { try { agents = await listAgents(cfg.apiKey); } catch (e) { agentsError = (e as Error).message; } }
  const last = cfg.lastSync;
  return (
    <div className="card p-5 space-y-4" data-testid="phantom-card">
      <div><p className="font-medium flex items-center gap-2 flex-wrap"><Plug size={16} className="text-brand" /> Phantombuster {cfg.apiKey ? <Badge tone={agentsError ? "amber" : "green"}>{agentsError ? "Verificar chave" : "Conectado"}</Badge> : <Badge>Desconectado</Badge>}</p>
        <p className="text-sm text-muted mt-1">Os perfis que os Phantoms encontram (Instagram, Google Maps, LinkedIn) entram sozinhos no CRM, sem duplicar. Nenhuma mensagem é enviada: a equipe aborda pela Prospecção ou pelo Pipeline.</p></div>
      {agentsError && <p className="rounded-xl bg-amber-500/10 p-3 text-sm">{agentsError}</p>}
      {last && <p className={cn("rounded-xl p-3 text-sm", last.error ? "bg-red-500/10 text-red-600" : "bg-surface-2")}>Última importação ({last.via === "webhook" ? "automática" : "manual"}{last.agent ? ` · ${last.agent}` : ""}) em {fmtDateTime(last.at)}: {last.error ? last.error : <><b>{last.created ?? 0}</b> novos, {last.updated ?? 0} já existiam, {last.skipped ?? 0} ignorados (sem nome, repetidos ou sem contato).</>}</p>}

      <ActionForm action={savePhantomConfig} success="Phantombuster salvo." className="grid sm:grid-cols-2 gap-4">
        <Field label="Chave da API" hint={cfg.apiKey ? `Atual: ${maskKey(cfg.apiKey)}. Deixe em branco para manter.` : "No Phantombuster: Workspace settings → API keys → Add API key."} className="sm:col-span-2"><input name="apiKey" type="password" className="input font-mono" autoComplete="off" placeholder={cfg.apiKey ? "••••••••" : "Cole a chave aqui"} /></Field>
        <Field label="Para onde vão os contatos"><select name="destination" className="input" defaultValue={cfg.destination}><option value="prospeccao">Prospecção (coluna Encontrada), recomendado</option><option value="pipeline">Pipeline (primeira etapa, só com WhatsApp ou e-mail)</option></select></Field>
        <Field label="Responsável pelos contatos"><select name="ownerId" className="input" defaultValue={cfg.ownerId ?? ""}><option value="">Eu</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Segmento padrão" hint="Usado quando o Phantom não traz a categoria do perfil." className="sm:col-span-2"><input name="segment" className="input" defaultValue={cfg.segment} /></Field>
        <div className="sm:col-span-2 flex justify-end"><SubmitButton>{cfg.apiKey ? "Salvar" : "Conectar Phantombuster"}</SubmitButton></div>
      </ActionForm>

      <div className="border-t border-line pt-4 space-y-3">
        <div><p className="font-medium text-sm">Automático: webhook</p><p className="text-xs text-muted">No Phantom: <b>Settings → Advanced Notification Settings → Webhook</b>, cole o endereço abaixo. A cada execução terminada, os resultados entram no CRM.</p></div>
        <CopyField label="Endereço do webhook" path={`/api/phantombuster/webhook?chave=${cfg.webhookSecret}`} hint="Contém uma chave. Se vazar, troque-a e atualize os Phantoms." />
        <ActionButton action={rotatePhantomSecret} confirm="Trocar a chave? O endereço antigo para de funcionar nos Phantoms." success="Chave trocada." className="btn-ghost btn-sm"><RefreshCw size={14} />Trocar chave</ActionButton>
      </div>

      {cfg.apiKey && !agentsError && <div className="border-t border-line pt-4 space-y-3">
        <div><p className="font-medium text-sm">Manual: escolher Phantoms e sincronizar</p><p className="text-xs text-muted">Busca todos os resultados já coletados pelos Phantoms marcados. Pode repetir sem medo: quem já está no CRM não é duplicado.</p></div>
        {agents.length ? <ActionForm action={savePhantomAgents} success="Phantoms salvos." className="space-y-2">
          <ul className="space-y-1">{agents.map((a) => <li key={a.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="agent" value={a.id} defaultChecked={cfg.agentIds.includes(a.id)} /><span className="font-medium">{a.name}</span><span className="text-xs text-muted">{a.script ?? ""}{a.lastEndedAt ? ` · última execução ${fmtDate(a.lastEndedAt)}` : ""}</span></label></li>)}</ul>
          <SubmitButton className="btn-secondary btn-sm">Salvar seleção</SubmitButton>
        </ActionForm> : <p className="text-sm text-muted">Nenhum Phantom nesta conta ainda.</p>}
        <div className="flex flex-wrap gap-2">
          {cfg.agentIds.length > 0 && <ActionButton action={syncPhantomNow} success="Sincronização concluída." className="btn-primary btn-sm"><RefreshCw size={14} />Sincronizar agora</ActionButton>}
          <ActionButton action={disconnectPhantom} confirm="Desconectar o Phantombuster? Os contatos já importados continuam no CRM." success="Phantombuster desconectado.">Desconectar</ActionButton>
        </div>
      </div>}
    </div>
  );
}

async function LeadIntakeSection() {
  const cfg = await getIntakeSettings();
  const hook = `/api/leads/entrada?chave=${cfg.key}`;
  return (
    <div className="space-y-5">
      <div className="card p-5 space-y-4">
        <div><p className="font-medium">Página de contato pronta</p><p className="text-sm text-muted">Coloque na bio do Instagram, em anúncios ou no site. Quem preencher cai direto no Pipeline, na primeira etapa, e o vendedor recebe um aviso.</p></div>
        <CopyField label="Link da página" path="/contato" hint="Para saber de onde veio, acrescente ?origem=Instagram&campanha=Nome-da-campanha no fim do link." />
      </div>
      <div className="card p-5 space-y-4">
        <div><p className="font-medium">Site e Meta Ads (endereço de recebimento)</p><p className="text-sm text-muted">Use este endereço no formulário do seu site ou numa automação do Make, Zapier ou n8n ligada aos formulários do Meta Ads (Facebook e Instagram). Campos aceitos: nome, whatsapp, email, empresa, mensagem, origem e campanha.</p></div>
        <CopyField label="Endereço (POST)" path={hook} hint="Guarde este endereço com cuidado: ele contém uma chave. Se vazar, troque a chave abaixo e atualize o site/automação." />
        <ActionButton action={rotateIntakeKey} confirm="Trocar a chave? O endereço antigo para de funcionar." success="Chave trocada." className="btn-ghost btn-sm"><RefreshCw size={14} />Trocar chave</ActionButton>
      </div>
      <div className="card p-5">
        <ActionForm action={saveIntakeDistribution} success="Salvo." className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="distribute" defaultChecked={cfg.distribute} /> Distribuir os leads entre os vendedores (perfil Comercial), um para cada, em rodízio</label>
          <SubmitButton className="btn-secondary btn-sm">Salvar</SubmitButton>
        </ActionForm>
        <p className="text-xs text-muted mt-2">Desligado, os leads entram sem responsável e os gestores recebem o aviso para distribuir.</p>
      </div>
    </div>
  );
}

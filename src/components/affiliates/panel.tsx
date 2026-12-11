"use client";
import * as React from "react";
import { Users, BadgeDollarSign, ArrowUpRight, Clock, Wallet, CalendarClock, Copy, RefreshCw, Link2, Info, Eye, EyeOff, Pencil, CalendarDays, Receipt, UserCog, FileText, Settings, KeyRound, Landmark } from "lucide-react";
import { Badge, Empty, Field, Modal, SubmitButton } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { useToast } from "@/components/toast";
import { brl, fmtDate, fmtDateTime, toInputDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PanelData } from "@/lib/affiliates/core";
import type { ActionResult } from "@/lib/affiliates/result";
import { unwrap } from "@/lib/affiliates/result";
import * as A from "@/app/afiliado/actions";

const createMyLink = unwrap(A.createMyLink), toggleMyLink = unwrap(A.toggleMyLink), updateMyBank = unwrap(A.updateMyBank), updateMyProfile = unwrap(A.updateMyProfile), requestMyWithdrawal = unwrap(A.requestMyWithdrawal), updateMyPassword = unwrap(A.updateMyPassword);

type Mode = "affiliate" | "admin";
const WD_STATUS: Record<string, { label: string; tone: "amber" | "green" | "red" }> = { PENDENTE: { label: "Pendente", tone: "amber" }, PAGO: { label: "Pago", tone: "green" }, RECUSADO: { label: "Recusado", tone: "red" } };

export function linkUrl(origin: string, code: string) { return `${origin}/indicacao/${code}`; }

function useCopy() {
  const toast = useToast();
  return (text: string) => { navigator.clipboard?.writeText(text).then(() => toast.push("Link copiado!"), () => toast.push("Não foi possível copiar. Selecione e copie o link.", "error")); };
}

function Card({ label, value, icon: Icon, highlight, action }: { label: string; value: string | number; icon: React.ComponentType<{ size?: number }>; highlight?: boolean; action?: React.ReactNode }) {
  return (
    <div className={cn("card p-4 animate-fadeUp", highlight && "border-brand/40 bg-gradient-to-br from-brand/10 to-transparent")}>
      <div className="flex items-start justify-between gap-2">
        <div className={cn("w-9 h-9 rounded-xl grid place-items-center", highlight ? "bg-brand text-white" : "bg-brand/10 text-brand")}><Icon size={18} /></div>
        {action}
      </div>
      <p className="mt-3 text-xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (f: string, t: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <CalendarDays size={14} className="text-muted" />
      <input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} className="input h-8 w-[132px] text-xs" aria-label="De" />
      <span className="text-muted">até</span>
      <input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} className="input h-8 w-[132px] text-xs" aria-label="Até" />
      {(from || to) && <button className="btn-ghost btn-sm" onClick={() => onChange("", "")}>Limpar</button>}
    </div>
  );
}

function inRange(d: Date | string, from: string, to: string) {
  const x = toInputDate(d);
  return (!from || x >= from) && (!to || x <= to);
}

function Pager({ total, page, size, setPage, setSize }: { total: number; page: number; size: number; setPage: (n: number) => void; setSize: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-t border-line">
      <select className="input h-8 w-[130px] text-xs" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>
        {[10, 20, 50].map((n) => <option key={n} value={n}>{n} por página</option>)}
      </select>
      <div className="flex items-center gap-1">
        <button className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
        <span className="h-8 min-w-8 px-2 grid place-items-center rounded-lg bg-brand text-white text-xs font-medium">{page}</span>
        <span className="text-xs text-muted px-1">de {pages}</span>
        <button className="btn-secondary btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próximo</button>
      </div>
    </div>
  );
}

function usePaged<T>(rows: T[]) {
  const [page, setPage] = React.useState(1); const [size, setSize] = React.useState(10);
  const safe = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  return { slice: rows.slice((safe - 1) * size, safe * size), pager: <Pager total={rows.length} page={safe} size={size} setPage={setPage} setSize={setSize} /> };
}

const mask = (v: string | null | undefined, show: boolean) => (v ? (show ? v : "•".repeat(Math.min(14, Math.max(4, v.length)))) : "—");
const bankLine = (b: Record<string, string | null> | null) => b ? (b.pixKey ? `Pix: ${b.pixKey}` : [b.bankName, b.bankAgency, b.bankAccount].filter(Boolean).join(" · ")) : "—";

export function AffiliatePanel({ data, origin, mode = "affiliate", adminBankAction }: { data: PanelData; origin: string; mode?: Mode; adminBankAction?: (fd: FormData) => Promise<ActionResult> }) {
  const { affiliate: a, balance: b, settings, links, statement, future, withdrawals, maxPercent } = data;
  const isAff = mode === "affiliate";
  const copy = useCopy();
  const current = links.find((l) => l.active);
  const currentUrl = current ? linkUrl(origin, current.code) : "";

  const [commission, setCommission] = React.useState(String(current?.commissionPercent ?? Math.min(settings.defaultCommission, maxPercent)));
  const [discount, setDiscount] = React.useState(String(current?.discountPercent ?? Math.max(0, maxPercent - Math.min(settings.defaultCommission, maxPercent))));
  const sum = (Number(commission) || 0) + (Number(discount) || 0);

  const today = toInputDate(new Date());
  const in4m = toInputDate(new Date(Date.now() + 1000 * 60 * 60 * 24 * 120));
  const [fr, setFr] = React.useState({ from: today, to: in4m });
  const [wr, setWr] = React.useState({ from: "", to: "" });
  const [sr, setSr] = React.useState({ from: "", to: "" });
  const [showBank, setShowBank] = React.useState(false);
  const [open, setOpen] = React.useState<null | "sacar" | "links" | "banco" | "perfil" | "config">(null);
  const saveBank = isAff ? updateMyBank : adminBankAction ? unwrap(adminBankAction) : null;
  const close = React.useCallback(() => setOpen(null), []);

  const fut = future.filter((f) => inRange(f.releaseAt, fr.from, fr.to));
  const futByDay = Object.entries(fut.reduce<Record<string, { total: number; names: string[] }>>((m, f) => { const k = toInputDate(f.releaseAt); m[k] ??= { total: 0, names: [] }; m[k].total += f.amount; m[k].names.push(f.name); return m; }, {}));
  const wds = withdrawals.filter((w) => inRange(w.requestedAt, wr.from, wr.to));
  const sts = statement.filter((s) => inRange(s.createdAt, sr.from, sr.to));
  const wPaged = usePaged(wds); const sPaged = usePaged(sts);
  const hasBank = !!(a.pixKey || (a.bankName && a.bankAccount));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Painel do afiliado</h1>
          <p className="text-sm text-muted mt-0.5">{isAff ? `Olá, ${a.name.split(" ")[0]}! Acompanhe suas indicações, comissões e saques.` : `${a.name} · ${a.email}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAff && <button className="btn-secondary" onClick={() => setOpen("config")}><Settings size={16} /> Configurações</button>}
          {current && <button className="btn-primary" onClick={() => copy(currentUrl)}><Copy size={16} /> {isAff ? "Copiar meu link de indicação" : "Copiar link atual"}</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card label="Contas ativas" value={b.activeAccounts} icon={Users} />
        <Card label="Comissão total" value={brl(b.total)} icon={BadgeDollarSign} />
        <Card label="Saques realizados" value={brl(b.paidOut)} icon={ArrowUpRight} />
        <Card label={b.pendingWithdrawals > 0 ? `Saldo a liberar · ${brl(b.pendingWithdrawals)} em saque` : "Saldo a liberar"} value={brl(b.toRelease)} icon={Clock} />
        <Card label="Saldo disponível" value={brl(b.available)} icon={Wallet} highlight
          action={isAff ? <button className="btn-primary btn-sm" onClick={() => setOpen("sacar")} disabled={b.available <= 0}>Sacar</button> : undefined} />
      </div>

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2 space-y-5 min-w-0">
          {/* Liberações futuras */}
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-line">
              <p className="font-medium">Liberações futuras</p>
              <DateRange from={fr.from} to={fr.to} onChange={(from, to) => setFr({ from, to })} />
            </div>
            {futByDay.length === 0 ? (
              <Empty icon={CalendarClock} title="Nenhuma liberação futura" hint={`Quando um indicado fecha e faz o primeiro pagamento, a sua comissão aparece aqui e fica ${settings.releaseDays} dias aguardando para ser liberada.`} />
            ) : (
              <ul className="divide-y divide-line">
                {futByDay.map(([day, v]) => (
                  <li key={day} className="p-4 flex items-center gap-3 text-sm">
                    <div className="w-12 text-center shrink-0"><p className="text-lg font-semibold leading-none">{day.slice(8, 10)}</p><p className="text-[10px] uppercase text-muted">{fmtDate(day + "T12:00:00", "MMM/yy")}</p></div>
                    <div className="flex-1 min-w-0"><p className="font-medium">Libera em {fmtDate(day + "T12:00:00")}</p><p className="text-xs text-muted truncate">{[...new Set(v.names)].join(", ")}</p></div>
                    <span className="font-semibold tabular-nums text-emerald-600">{brl(v.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Histórico de saques */}
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-line">
              <p className="font-medium">Histórico de saques <span className="text-xs text-muted font-normal ml-1">{wds.length} {wds.length === 1 ? "item" : "itens"}</span></p>
              <DateRange from={wr.from} to={wr.to} onChange={(from, to) => setWr({ from, to })} />
            </div>
            {wds.length === 0 ? <Empty icon={Receipt} title="Nenhum saque ainda" hint={isAff ? "Quando houver saldo disponível, clique em Sacar." : undefined} /> : (<>
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Data</th><th>Valor</th><th>Status</th><th>Conta bancária</th><th>Nota fiscal</th><th className="text-right">Comprovante</th></tr></thead><tbody>
                {wPaged.slice.map((w) => (
                  <tr key={w.id}>
                    <td className="whitespace-nowrap">{fmtDateTime(w.requestedAt)}</td>
                    <td className="tabular-nums font-medium">{brl(w.amount)}</td>
                    <td><Badge tone={WD_STATUS[w.status]?.tone ?? "gray"}>{WD_STATUS[w.status]?.label ?? w.status}</Badge>{w.status === "RECUSADO" && w.notes && <p className="text-[11px] text-muted mt-1 max-w-[220px]">{w.notes}</p>}</td>
                    <td className="text-xs text-muted max-w-[220px] truncate">{bankLine(w.bank)}</td>
                    <td>{w.invoiceUrl ? <a href={w.invoiceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand hover:underline max-w-[160px] truncate" title={w.invoiceName ?? "Nota fiscal"}><FileText size={13} /> {w.invoiceName ?? "Ver NF"}</a> : <span className="text-muted text-xs">—</span>}</td>
                    <td className="text-right">{w.receiptUrl ? <a href={w.receiptUrl} target="_blank" rel="noreferrer" className="btn-ghost btn-sm" title="Ver comprovante"><Eye size={15} /></a> : <span className="text-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody></table></div>
              {wPaged.pager}
            </>)}
          </div>

          {/* Extrato de indicações */}
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-line">
              <p className="font-medium">Extrato de indicações <span className="text-xs text-muted font-normal ml-1">{sts.length} {sts.length === 1 ? "item" : "itens"}</span></p>
              <DateRange from={sr.from} to={sr.to} onChange={(from, to) => setSr({ from, to })} />
            </div>
            {sts.length === 0 ? <Empty icon={Users} title="Nenhuma indicação ainda" hint={isAff ? "Compartilhe seu link. Cada pessoa que preencher o formulário aparece aqui." : undefined} /> : (<>
              <div className="overflow-x-auto"><table className="table"><thead><tr><th>Indicado</th><th>Serviço</th><th>Data</th><th>Valor do contrato</th><th>%</th><th>Comissão</th><th>Status</th></tr></thead><tbody>
                {sPaged.slice.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.name}</td>
                    <td className="text-muted">{s.service ?? "—"}</td>
                    <td className="whitespace-nowrap">{fmtDate(s.createdAt)}</td>
                    <td className="tabular-nums">{s.saleValue !== null ? brl(s.saleValue) : "—"}</td>
                    <td className="tabular-nums">{s.percent}%</td>
                    <td className="tabular-nums font-medium">{s.commission > 0 ? brl(s.commission) : "—"}</td>
                    <td><Badge tone={s.status.tone}>{s.status.label}</Badge>{s.releaseAt && <p className="text-[11px] text-muted mt-1">{new Date(s.releaseAt) > new Date() ? `libera em ${fmtDate(s.releaseAt)}` : "comissão liberada"}</p>}</td>
                  </tr>
                ))}
              </tbody></table></div>
              {sPaged.pager}
            </>)}
          </div>
        </div>

        <div className="space-y-5 min-w-0">
          {/* Link de indicação */}
          <div className="card p-4 space-y-4">
            <p className="font-medium flex items-center gap-2"><Link2 size={16} className="text-brand" /> Link de indicação</p>
            {isAff && (
              <ActionForm action={createMyLink} success="Novo link criado! Ele já é o seu link atual." className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Sua comissão"><div className="relative"><input name="commission" type="number" min={0} max={maxPercent} step="0.5" className="input pr-7" value={commission} onChange={(e) => setCommission(e.target.value)} /><span className="absolute right-3 top-2.5 text-xs text-muted">%</span></div></Field>
                  <Field label="Desconto do indicado"><div className="relative"><input name="discount" type="number" min={0} max={maxPercent} step="0.5" className="input pr-7" value={discount} onChange={(e) => setDiscount(e.target.value)} /><span className="absolute right-3 top-2.5 text-xs text-muted">%</span></div></Field>
                </div>
                <p className={cn("text-xs rounded-xl px-3 py-2 flex gap-2", sum > maxPercent ? "bg-red-500/10 text-red-600" : "bg-brand/10 text-fg")}>
                  <Info size={14} className="shrink-0 mt-0.5 text-brand" />
                  <span>Você tem <b>{maxPercent}%</b> para dividir como quiser entre a sua comissão e o desconto do cliente indicado.{sum > maxPercent && ` Agora a soma está em ${sum}%.`}</span>
                </p>
                <SubmitButton className="btn-secondary w-full" pendingText="Criando..."><RefreshCw size={15} /> Criar novo link com essa divisão</SubmitButton>
              </ActionForm>
            )}
            <div>
              <label className="label">Link atual</label>
              {current ? (
                <>
                  <div className="flex gap-2"><input readOnly value={currentUrl} className="input text-xs" onFocus={(e) => e.currentTarget.select()} /><button className="btn-secondary shrink-0" onClick={() => copy(currentUrl)}><Copy size={15} /> Copiar</button></div>
                  <p className="text-[11px] text-muted mt-1">Comissão {current.commissionPercent}% · desconto do indicado {current.discountPercent}% · {current.clicks} acessos</p>
                </>
              ) : <p className="text-sm text-muted">{isAff ? "Você ainda não tem link. Escolha a divisão acima e crie o seu." : "Este afiliado ainda não criou um link."}</p>}
            </div>
            <div className="flex flex-wrap gap-2 pt-1 border-t border-line">
              <button className="btn-ghost btn-sm" onClick={() => setOpen("links")}>Gerenciar links ({links.length})</button>
              {isAff && <button className="btn-ghost btn-sm" onClick={() => setOpen("perfil")}><UserCog size={14} /> Editar cadastro</button>}
            </div>
          </div>

          {/* Dados bancários */}
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="font-medium">Dados bancários</p>
              <div className="flex gap-1">
                <button className="btn-ghost btn-icon" onClick={() => setShowBank((s) => !s)} title={showBank ? "Esconder" : "Mostrar"}>{showBank ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                {saveBank && <button className="btn-ghost btn-icon" onClick={() => setOpen("banco")} title="Editar"><Pencil size={15} /></button>}
              </div>
            </div>
            {!hasBank ? <p className="text-sm text-muted">{isAff ? "Cadastre seus dados para receber a comissão." : "Não cadastrados."} {saveBank && <button className="text-brand font-medium" onClick={() => setOpen("banco")}>Cadastrar agora</button>}</p> : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2"><dt className="text-xs text-muted">Chave Pix</dt><dd className="font-medium break-all">{mask(a.pixKey, showBank)}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-muted">Banco</dt><dd className="font-medium">{mask(a.bankName, showBank)}</dd></div>
                <div><dt className="text-xs text-muted">Agência</dt><dd className="font-medium">{mask(a.bankAgency, showBank)}</dd></div>
                <div><dt className="text-xs text-muted">Conta</dt><dd className="font-medium">{mask(a.bankAccount, showBank)}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-muted">Titular</dt><dd className="font-medium">{mask(a.holderName, showBank)}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-muted">CPF/CNPJ do titular</dt><dd className="font-medium">{mask(a.holderDocument, showBank)}</dd></div>
              </dl>
            )}
          </div>

          <div className="card p-4 text-xs text-muted space-y-1.5">
            <p className="font-medium text-fg text-sm">Como funciona</p>
            <p>1. Compartilhe seu link. Quem preencher vira uma oportunidade na Forte com o seu nome.</p>
            <p>2. Quando a pessoa fecha contrato e faz o primeiro pagamento, você ganha a sua % sobre o valor do contrato, uma única vez.</p>
            <p>3. A comissão fica {settings.releaseDays} dias &quot;a liberar&quot; e depois vai para o saldo disponível.</p>
            <p>4. Peça o saque (mínimo {brl(settings.minWithdrawal)}) anexando a <b>nota fiscal</b> do valor — ela é obrigatória para declararmos os impostos. A Forte paga e anexa o comprovante aqui.</p>
          </div>
        </div>
      </div>

      {/* Modais */}
      <Modal open={open === "sacar"} onClose={close} title="Solicitar saque" size="sm">
        {!hasBank ? (
          <div className="space-y-3 text-sm"><p>Antes de sacar, cadastre sua chave Pix ou dados bancários.</p><button className="btn-primary w-full" onClick={() => setOpen("banco")}>Cadastrar dados bancários</button></div>
        ) : (
          <ActionForm action={requestMyWithdrawal} success="Pedido de saque enviado! A Forte vai processar o pagamento." onDone={close} className="space-y-3">
            <p className="text-sm">Saldo disponível: <b>{brl(b.available)}</b></p>
            <Field label="Valor do saque (R$)" hint={`Mínimo de ${brl(settings.minWithdrawal)}.`}><input name="amount" type="number" step="0.01" min={settings.minWithdrawal} max={b.available} defaultValue={b.available.toFixed(2)} className="input" required /></Field>
            <Field label="Nota fiscal (obrigatória)" hint="Emita a NF no valor do saque, em nome da Forte Company, e anexe em PDF, XML ou imagem (até 10 MB). Usamos para declarar os impostos.">
              <input type="file" name="invoice" accept="application/pdf,.pdf,.xml,text/xml,application/xml,image/*" required className="block w-full text-xs file:mr-3 file:h-9 file:px-3 file:rounded-lg file:border-0 file:bg-brand/10 file:text-brand file:font-medium" />
            </Field>
            <p className="text-xs text-muted">O pagamento vai para: {bankLine({ pixKey: a.pixKey, bankName: a.bankName, bankAgency: a.bankAgency, bankAccount: a.bankAccount })} · <button type="button" className="text-brand" onClick={() => setOpen("banco")}>alterar</button></p>
            <div className="flex justify-end"><SubmitButton pendingText="Enviando...">Confirmar saque</SubmitButton></div>
          </ActionForm>
        )}
      </Modal>

      <Modal open={open === "links"} onClose={close} title="Seus links de indicação" size="lg">
        {links.length === 0 ? <p className="text-sm text-muted">Nenhum link criado.</p> : (
          <div className="overflow-x-auto -mx-5"><table className="table"><thead><tr><th>Link</th><th>Divisão</th><th>Acessos</th><th>Indicações</th><th>Status</th>{isAff && <th />}</tr></thead><tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td><button className="text-xs font-mono hover:text-brand flex items-center gap-1" onClick={() => copy(linkUrl(origin, l.code))}><Copy size={12} />/indicacao/{l.code}</button><p className="text-[11px] text-muted">criado em {fmtDate(l.createdAt)}</p></td>
                <td className="text-xs">{l.commissionPercent}% comissão<br />{l.discountPercent}% desconto</td>
                <td className="tabular-nums">{l.clicks}</td>
                <td className="tabular-nums">{l.referrals}</td>
                <td><Badge tone={l.active ? "green" : "gray"}>{l.active ? "Ativo" : "Desativado"}</Badge></td>
                {isAff && <td className="text-right"><ActionButton action={() => toggleMyLink(l.id, !l.active)} success={l.active ? "Link desativado." : "Link reativado."}>{l.active ? "Desativar" : "Reativar"}</ActionButton></td>}
              </tr>
            ))}
          </tbody></table></div>
        )}
        <p className="text-xs text-muted mt-3">O link atual é o mais recente que está ativo. Indicações feitas por links antigos continuam valendo com a divisão daquele link.</p>
      </Modal>

      {saveBank && (
        <Modal open={open === "banco"} onClose={close} title="Dados bancários para receber a comissão" size="md">
          <ActionForm action={saveBank} success="Dados bancários salvos." onDone={close} className="space-y-3">
            <Field label="Chave Pix" hint="Com a chave Pix, banco e conta são opcionais."><input name="pixKey" defaultValue={a.pixKey ?? ""} className="input" /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Banco" className="col-span-3 sm:col-span-1"><input name="bankName" defaultValue={a.bankName ?? ""} className="input" /></Field>
              <Field label="Agência"><input name="bankAgency" defaultValue={a.bankAgency ?? ""} className="input" /></Field>
              <Field label="Conta"><input name="bankAccount" defaultValue={a.bankAccount ?? ""} className="input" /></Field>
            </div>
            <Field label="Nome do titular"><input name="holderName" defaultValue={a.holderName ?? a.name} className="input" required /></Field>
            <Field label="CPF/CNPJ do titular"><input name="holderDocument" defaultValue={a.holderDocument ?? a.document ?? ""} className="input" /></Field>
            <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}

      {isAff && (
        <Modal open={open === "config"} onClose={close} title="Configurações" size="md">
          <div className="space-y-5">
            <section className="space-y-3">
              <p className="text-sm font-medium flex items-center gap-2"><Landmark size={15} className="text-brand" /> Dados bancários</p>
              <ActionForm action={updateMyBank} success="Dados bancários salvos." className="space-y-3">
                <Field label="Chave Pix" hint="Com a chave Pix, banco e conta são opcionais."><input name="pixKey" defaultValue={a.pixKey ?? ""} className="input" /></Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Banco" className="col-span-3 sm:col-span-1"><input name="bankName" defaultValue={a.bankName ?? ""} className="input" /></Field>
                  <Field label="Agência"><input name="bankAgency" defaultValue={a.bankAgency ?? ""} className="input" /></Field>
                  <Field label="Conta"><input name="bankAccount" defaultValue={a.bankAccount ?? ""} className="input" /></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Nome do titular"><input name="holderName" defaultValue={a.holderName ?? a.name} className="input" required /></Field>
                  <Field label="CPF/CNPJ do titular"><input name="holderDocument" defaultValue={a.holderDocument ?? a.document ?? ""} className="input" /></Field>
                </div>
                <div className="flex justify-end"><SubmitButton className="btn-secondary">Salvar dados bancários</SubmitButton></div>
              </ActionForm>
            </section>
            <section className="space-y-3 pt-4 border-t border-line">
              <p className="text-sm font-medium flex items-center gap-2"><KeyRound size={15} className="text-brand" /> Nova senha</p>
              <ActionForm action={updateMyPassword} success="Senha alterada." className="space-y-3">
                <Field label="Senha atual"><input name="currentPassword" type="password" className="input" autoComplete="current-password" required /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Nova senha"><input name="newPassword" type="password" minLength={8} placeholder="Mín. 8, com letras e números" className="input" autoComplete="new-password" required /></Field>
                  <Field label="Repita a nova senha"><input name="confirmPassword" type="password" minLength={8} placeholder="Mín. 8, com letras e números" className="input" autoComplete="new-password" required /></Field>
                </div>
                <div className="flex justify-end"><SubmitButton className="btn-secondary">Alterar senha</SubmitButton></div>
              </ActionForm>
            </section>
          </div>
        </Modal>
      )}

      {isAff && (
        <Modal open={open === "perfil"} onClose={close} title="Editar cadastro" size="md">
          <ActionForm action={updateMyProfile} success="Cadastro atualizado." onDone={close} className="space-y-3">
            <Field label="Nome"><input name="name" defaultValue={a.name} className="input" required /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="WhatsApp"><input name="phone" defaultValue={a.phone ?? ""} className="input" /></Field>
              <Field label="CPF/CNPJ"><input name="document" defaultValue={a.document ?? ""} className="input" /></Field>
            </div>
            <p className="text-xs text-muted pt-2 border-t border-line">Trocar senha (opcional)</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Senha atual"><input name="currentPassword" type="password" className="input" autoComplete="current-password" /></Field>
              <Field label="Nova senha"><input name="newPassword" type="password" className="input" minLength={8} placeholder="Mín. 8, com letras e números" autoComplete="new-password" /></Field>
            </div>
            <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
          </ActionForm>
        </Modal>
      )}
    </div>
  );
}

"use client";
import * as React from "react";
import { useTheme } from "next-themes";
import { X, Palette, MessageCircle, Users, ClipboardCheck, Globe, Check, GripVertical, Phone, Star, Clock, LayoutGrid, Table2, Building2, Mail, User, KanbanSquare, Video, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/toast";
import { setThemeAction } from "@/app/(app)/actions";
import type { SessionUser } from "@/lib/auth";
import {
  ACCENTS, FONT_SIZES, CONV_FIELDS, CONV_MAX, CONTACT_FIELDS, CONTACT_TABS, ACTIVITY_COLUMNS, TIMEZONES, DEFAULT_PREFS,
  applyPrefsToDocument, normalizePrefs, type UiPrefs, type Accent, type FontSize, type ConvField, type ContactField, type ContactTab,
} from "@/lib/ui-prefs";
import { useUiPrefs } from "./ui-prefs-provider";

const SECTIONS = [
  { key: "aparencia", label: "Aparência", icon: Palette },
  { key: "conversas", label: "Conversas", icon: MessageCircle },
  { key: "contatos", label: "Contatos", icon: Users },
  { key: "atividades", label: "Atividades", icon: ClipboardCheck },
  { key: "idioma", label: "Idioma e região", icon: Globe },
] as const;

type ThemeChoice = "system" | "light" | "dark";

export function CustomizeModal({ user }: { user: SessionUser }) {
  const { prefs, setPrefs, customizeOpen, closeCustomize, section } = useUiPrefs();
  const { theme, setTheme } = useTheme();
  const toast = useToast();
  const [tab, setTab] = React.useState<string>(section);
  const [draft, setDraft] = React.useState<UiPrefs>(prefs);
  const [themeDraft, setThemeDraft] = React.useState<ThemeChoice>("system");

  React.useEffect(() => {
    if (!customizeOpen) return;
    setDraft(prefs); setTab(section);
    setThemeDraft(((theme as ThemeChoice) || (user.theme as ThemeChoice) || "system"));
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customizeOpen]);

  // pré-visualização ao vivo de cor e tamanho; volta ao salvo se cancelar
  React.useEffect(() => { if (customizeOpen) applyPrefsToDocument(draft); }, [draft, customizeOpen]);
  const cancel = React.useCallback(() => { applyPrefsToDocument(prefs); closeCustomize(); }, [prefs, closeCustomize]);

  React.useEffect(() => {
    if (!customizeOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cancel();
    document.addEventListener("keydown", onKey); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [customizeOpen, cancel]);

  if (!customizeOpen) return null;

  const save = () => {
    setPrefs(draft);
    if (themeDraft !== theme) { setTheme(themeDraft); setThemeAction(themeDraft); }
    toast.push("Personalização salva.");
    closeCustomize();
  };
  const restore = () => { setDraft({ ...DEFAULT_PREFS, collapsed: draft.collapsed }); setThemeDraft("system"); };
  const up = (p: Partial<UiPrefs>) => setDraft((d) => normalizePrefs({ ...d, ...p }));

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal aria-label="Personalizar">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={cancel} />
      <div className="relative w-full max-w-5xl h-[92vh] sm:h-[min(760px,90vh)] card rounded-b-none sm:rounded-2xl flex flex-col overflow-hidden animate-fadeUp">
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-line">
          <div><h3 className="text-lg font-semibold tracking-tight">Personalizar o FORTE CRM</h3><p className="text-sm text-muted">Aparência, conversas, contatos, atividades e idioma. Vale só para você.</p></div>
          <button onClick={cancel} className="btn-ghost btn-icon" aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          <nav className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-line p-2 sm:p-3 flex sm:flex-col gap-1 overflow-x-auto">
            {SECTIONS.map((s) => (
              <button key={s.key} onClick={() => setTab(s.key)} className={cn("flex items-center gap-2.5 px-3 h-10 rounded-xl text-sm whitespace-nowrap transition", tab === s.key ? "bg-brand/10 text-brand font-medium" : "text-muted hover:text-fg hover:bg-surface-2")}>
                <s.icon size={17} /> {s.label}
              </button>
            ))}
          </nav>
          <div className="flex-1 min-w-0 overflow-y-auto p-5 sm:p-6">
            {tab === "aparencia" && <Appearance draft={draft} up={up} themeDraft={themeDraft} setThemeDraft={setThemeDraft} />}
            {tab === "conversas" && <Conversations draft={draft} up={up} />}
            {tab === "contatos" && <Contacts draft={draft} up={up} />}
            {tab === "atividades" && <Activities draft={draft} up={up} />}
            {tab === "idioma" && <Region draft={draft} up={up} />}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-line bg-surface-2/50">
          <button onClick={restore} className="btn-ghost">Restaurar padrão</button>
          <div className="flex gap-2"><button onClick={cancel} className="btn-secondary">Cancelar</button><button onClick={save} className="btn-primary min-w-[96px]">Salvar</button></div>
        </div>
      </div>
    </div>
  );
}

type SecProps = { draft: UiPrefs; up: (p: Partial<UiPrefs>) => void };

function H({ title, hint }: { title: string; hint?: string }) {
  return <div className="mb-3"><p className="font-semibold text-sm">{title}</p>{hint && <p className="text-xs text-muted mt-0.5">{hint}</p>}</div>;
}

function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cn("relative w-10 h-6 rounded-full transition shrink-0 disabled:opacity-40", on ? "bg-brand" : "bg-line")}>
      <span className={cn("absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all", on ? "left-5" : "left-1")} />
    </button>
  );
}

function ToggleList<K extends string>({ items, active, onToggle, max }: { items: Record<K, string>; active: K[]; onToggle: (k: K, on: boolean) => void; max?: number }) {
  return (
    <ul className="rounded-2xl border border-line divide-y divide-line overflow-hidden">
      {(Object.keys(items) as K[]).map((k) => {
        const on = active.includes(k);
        return (
          <li key={k} className="flex items-center justify-between gap-3 px-4 h-12 text-sm">
            <span>{items[k]}</span>
            <Toggle on={on} label={items[k]} disabled={!on && !!max && active.length >= max} onChange={(v) => onToggle(k, v)} />
          </li>
        );
      })}
    </ul>
  );
}

/* ───────── Aparência ───────── */
function Appearance({ draft, up, themeDraft, setThemeDraft }: SecProps & { themeDraft: ThemeChoice; setThemeDraft: (t: ThemeChoice) => void }) {
  const themes: { k: ThemeChoice; l: string }[] = [{ k: "system", l: "Sistema" }, { k: "light", l: "Claro" }, { k: "dark", l: "Escuro" }];
  return (
    <div className="space-y-8">
      <section>
        <H title="Tema" />
        <div className="grid grid-cols-3 gap-3">
          {themes.map((t) => (
            <button key={t.k} onClick={() => setThemeDraft(t.k)} className={cn("rounded-2xl border overflow-hidden text-left transition", themeDraft === t.k ? "border-brand ring-2 ring-brand/30" : "border-line hover:border-muted/50")}>
              <ThemeThumb kind={t.k} />
              <div className="flex items-center gap-2 px-3 h-11 border-t border-line text-sm"><span className={cn("w-4 h-4 rounded-full border-2 grid place-items-center", themeDraft === t.k ? "border-brand" : "border-muted/60")}>{themeDraft === t.k && <span className="w-2 h-2 rounded-full bg-brand" />}</span>{t.l}</div>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted mt-2">Em Sistema, o FORTE CRM acompanha o tema do seu computador ou celular.</p>
      </section>
      <section>
        <H title="Cor do tema" />
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
          {(Object.keys(ACCENTS) as Accent[]).map((k) => (
            <button key={k} onClick={() => up({ accent: k })} className={cn("rounded-2xl border p-3 text-left transition", draft.accent === k ? "border-brand ring-2 ring-brand/30" : "border-line hover:border-muted/50")}>
              <span className="w-8 h-8 rounded-full grid place-items-center text-white" style={{ background: `rgb(${ACCENTS[k].base})` }}>{draft.accent === k && <Check size={15} />}</span>
              <p className="text-sm mt-3">{ACCENTS[k].label}</p>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted mt-2">A cor vale para botões, destaques e itens ativos em toda a plataforma. A logo continua com a cor oficial.</p>
      </section>
      <section>
        <H title="Tamanho da letra" />
        <div className="inline-flex rounded-xl border border-line p-1 gap-1 flex-wrap">
          {(Object.keys(FONT_SIZES) as FontSize[]).map((k) => (
            <button key={k} onClick={() => up({ fontSize: k })} className={cn("h-9 px-4 rounded-lg text-sm transition flex items-center gap-2", draft.fontSize === k ? "bg-brand text-white" : "text-muted hover:text-fg hover:bg-surface-2")}>
              <span style={{ fontSize: FONT_SIZES[k].px - 2 }} className="font-semibold">Aa</span>{FONT_SIZES[k].label}
            </button>
          ))}
        </div>
      </section>
      <section>
        <H title="Menu lateral" />
        <div className="flex items-center justify-between rounded-2xl border border-line px-4 h-12 text-sm max-w-md"><span>Começar com o menu recolhido</span><Toggle on={draft.collapsed} onChange={(v) => up({ collapsed: v })} /></div>
      </section>
    </div>
  );
}

function ThemeThumb({ kind }: { kind: ThemeChoice }) {
  const Light = () => <div className="absolute inset-0 bg-white p-3 flex gap-2"><div className="w-1/3 rounded-lg bg-violet-50" /><div className="flex-1 space-y-2"><div className="h-2.5 w-2/3 rounded bg-gray-200" /><div className="h-14 rounded-lg bg-gray-100" /></div></div>;
  const Dark = () => <div className="absolute inset-0 bg-[#0f1729] p-3 flex gap-2"><div className="w-1/3 rounded-lg bg-[#1e293b]" /><div className="flex-1 space-y-2"><div className="h-2.5 w-2/3 rounded bg-[#334155]" /><div className="h-14 rounded-lg bg-[#1e293b]" /></div></div>;
  return (
    <div className="relative h-24 sm:h-28">
      {kind === "light" && <Light />}
      {kind === "dark" && <Dark />}
      {kind === "system" && <><Light /><div className="absolute inset-0" style={{ clipPath: "polygon(62% 0, 100% 0, 100% 100%, 38% 100%)" }}><Dark /></div></>}
    </div>
  );
}

/* ───────── Conversas ───────── */
function Conversations({ draft, up }: SecProps) {
  const active = draft.conv;
  const toggle = (k: ConvField, on: boolean) => up({ conv: on ? [...active, k].slice(0, CONV_MAX) : active.filter((x) => x !== k) });
  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
      <div>
        <H title="Card da conversa" hint="Escolha o que aparece em cada conversa da lista do FORTE CHAT." />
        <ToggleList items={CONV_FIELDS} active={active} onToggle={toggle} max={CONV_MAX} />
        <p className="text-xs text-muted mt-2">{active.length} de {Object.keys(CONV_FIELDS).length} campos ativos. No máximo {CONV_MAX} ao mesmo tempo.</p>
      </div>
      <div className="card p-4 lg:sticky lg:top-0">
        <p className="text-[11px] font-semibold tracking-widest text-brand mb-3">PRÉ-VISUALIZAÇÃO</p>
        <div className="rounded-xl border border-line p-3 flex gap-3">
          <div className={cn("relative w-11 h-11 rounded-full bg-orange-500 text-white grid place-items-center text-sm font-semibold shrink-0", active.includes("tipo") && "ring-2 ring-gold/50")}>MS<span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-surface grid place-items-center"><Phone size={7} className="text-white" /></span></div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2"><p className="font-medium text-sm truncate flex-1">Maria Silva</p><span className="text-[11px] text-gold font-semibold">15:06</span></div>
            <div className="flex items-center gap-2"><p className="text-[13px] text-muted truncate flex-1">Oi! Ainda tenho interesse no plano...</p>{active.includes("favorito") && <Star size={12} className="text-gold fill-gold" />}<span className="min-w-5 h-5 px-1.5 rounded-full bg-gold text-black text-[11px] font-bold grid place-items-center">2</span></div>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap text-[10px]">
              {active.includes("tipo") && <span className="font-semibold uppercase tracking-wide text-gold">lead</span>}
              {active.includes("empresa") && <span className="text-muted">· Academia Vida</span>}
              {active.includes("status") && <span className="text-muted">· Aguardando</span>}
              {active.includes("tempo") && <span className="text-amber-600 flex items-center gap-0.5"><Clock size={10} /> 2 h sem resposta</span>}
              {active.includes("etiquetas") && <span className="w-2 h-2 rounded-full bg-violet-500" />}
              {active.includes("atendente") && <span className="ml-auto text-muted">Ana Lima</span>}
            </div>
          </div>
        </div>
        <p className="text-xs text-muted mt-3">Exemplo com dados fictícios.</p>
      </div>
    </div>
  );
}

/* ───────── Contatos ───────── */
function Contacts({ draft, up }: SecProps) {
  const { fields, tabs } = draft.contact;
  const tf = (k: ContactField, on: boolean) => up({ contact: { tabs, fields: on ? [...fields, k] : fields.filter((x) => x !== k) } });
  const tt = (k: ContactTab, on: boolean) => up({ contact: { fields, tabs: on ? [...tabs, k] : tabs.filter((x) => x !== k) } });
  const icon: Partial<Record<ContactField, React.ComponentType<{ size?: number }>>> = { nome: User, empresa: Building2, telefone: Phone, email: Mail, responsavel: User };
  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
      <div className="space-y-6">
        <div><H title="Painel do contato" hint="O que aparece na aba Dados do painel lateral do contato (FORTE CHAT)." /><ToggleList items={CONTACT_FIELDS} active={fields} onToggle={tf} /></div>
        <div><H title="Abas do painel" hint="A aba Dados fica sempre visível." /><ToggleList items={CONTACT_TABS} active={tabs} onToggle={tt} /></div>
      </div>
      <div className="card p-4 lg:sticky lg:top-0 text-sm">
        <p className="text-[11px] font-semibold tracking-widest text-brand mb-3">PRÉ-VISUALIZAÇÃO</p>
        <div className="flex gap-1 mb-3 text-xs"><span className="px-2 py-1 rounded-lg bg-brand/10 text-brand font-medium">Dados</span>{tabs.map((t) => <span key={t} className="px-2 py-1 rounded-lg text-muted">{CONTACT_TABS[t].replace("Aba ", "")}</span>)}</div>
        <div className="space-y-2">
          {(["nome", "empresa", "telefone", "email", "responsavel"] as ContactField[]).filter((k) => fields.includes(k)).map((k) => { const I = icon[k]!; return <div key={k} className="flex items-center gap-2 text-xs"><I size={13} /><span className="text-muted w-20">{CONTACT_FIELDS[k]}</span><span className="truncate">{{ nome: "Maria Silva", empresa: "Academia Vida", telefone: "(84) 99999-0000", email: "maria@email.com", responsavel: "Ana Lima" }[k as "nome"]}</span></div>; })}
          {fields.includes("pipeline") && <div className="rounded-xl border border-line p-2.5 text-xs flex items-center gap-2"><KanbanSquare size={13} className="text-muted" /> Proposta enviada · R$ 3.500</div>}
          {fields.includes("cliente") && <div className="rounded-xl border border-line p-2.5 text-xs">Cliente · Ativo · contrato R$ 1.850</div>}
          {fields.includes("atalhos") && <div className="rounded-xl border border-line p-2 text-xs flex items-center gap-1.5 text-muted"><ExternalLink size={12} /> Abrir ficha do cliente</div>}
          {fields.includes("reunioes") && <div className="text-xs flex items-center gap-1.5 text-muted"><Video size={12} /> Últimas reuniões</div>}
        </div>
        <p className="text-xs text-muted mt-3">Exemplo com dados fictícios.</p>
      </div>
    </div>
  );
}

/* ───────── Atividades ───────── */
function Activities({ draft, up }: SecProps) {
  const cols = draft.activities.columns;
  const [drag, setDrag] = React.useState<number | null>(null);
  const setCols = (c: typeof cols) => up({ activities: { ...draft.activities, columns: c } });
  const move = (from: number, to: number) => { if (from === to) return; const c = [...cols]; const [x] = c.splice(from, 1); c.splice(to, 0, x); setCols(c); };
  const onCount = cols.filter((c) => c.on).length;
  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <H title="Visualização de Minhas Tarefas" />
        <div className="inline-flex rounded-xl border border-line p-1 gap-1">
          {([["cards", "Cards", LayoutGrid], ["tabela", "Tabela", Table2]] as const).map(([k, l, I]) => (
            <button key={k} onClick={() => up({ activities: { ...draft.activities, view: k } })} className={cn("h-9 px-4 rounded-lg text-sm flex items-center gap-2", draft.activities.view === k ? "bg-brand text-white" : "text-muted hover:text-fg hover:bg-surface-2")}><I size={15} /> {l}</button>
          ))}
        </div>
      </div>
      <div>
        <H title="Colunas da tabela de atividades" hint="Escolha e ordene as colunas da tela de Atividades (Minhas Tarefas em modo tabela)." />
        <div className="rounded-2xl border border-line overflow-hidden">
          <div className="flex items-center justify-between px-4 h-10 border-b border-line text-[11px] font-semibold tracking-wider text-muted uppercase"><span>Na tabela · {onCount} <span className="normal-case font-normal tracking-normal">· arraste para reordenar</span></span><span className="min-w-6 h-6 px-1.5 rounded-full bg-brand text-white grid place-items-center text-xs">{cols.length}</span></div>
          <ul>
            {cols.map((c, i) => (
              <li key={c.key} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i); } }} onDragEnd={() => setDrag(null)}
                className={cn("flex items-center gap-3 px-4 h-11 text-sm border-b border-line/60 last:border-0 bg-surface", drag === i && "opacity-60 bg-surface-2")}>
                <GripVertical size={15} className="text-muted cursor-grab active:cursor-grabbing" />
                <span className="flex-1">{ACTIVITY_COLUMNS[c.key]}</span>
                <span className="flex gap-0.5 sm:hidden">
                  <button className="btn-ghost btn-sm px-2" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Subir">↑</button>
                  <button className="btn-ghost btn-sm px-2" disabled={i === cols.length - 1} onClick={() => move(i, i + 1)} aria-label="Descer">↓</button>
                </span>
                <Toggle on={c.on} label={ACTIVITY_COLUMNS[c.key]} disabled={c.on && onCount <= 1} onChange={(v) => setCols(cols.map((x) => (x.key === c.key ? { ...x, on: v } : x)))} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ───────── Idioma e região ───────── */
function Region({ draft, up }: SecProps) {
  const r = draft.region;
  const now = new Date();
  let sample = "";
  try { sample = new Intl.DateTimeFormat("pt-BR", { timeZone: r.timeZone, dateStyle: "full", timeStyle: "short", hour12: r.hour12 }).format(now); } catch { sample = now.toLocaleString("pt-BR"); }
  return (
    <div className="space-y-6 max-w-xl">
      <div>
        <H title="Idioma" />
        <select className="input" value={r.language} onChange={() => {}}>
          <option value="pt-BR">Português (Brasil)</option>
          <option disabled>English — em breve</option>
          <option disabled>Español — em breve</option>
        </select>
      </div>
      <div>
        <H title="Fuso horário" hint="Usado no relógio do topo e na pré-visualização de datas." />
        <select className="input" value={r.timeZone} onChange={(e) => up({ region: { ...r, timeZone: e.target.value } })}>
          {TIMEZONES.map(([z, l]) => <option key={z} value={z}>{l}</option>)}
        </select>
      </div>
      <div className="rounded-2xl border border-line divide-y divide-line">
        <div className="flex items-center justify-between px-4 h-12 text-sm"><span>Formato de 12 horas (AM/PM)</span><Toggle on={r.hour12} onChange={(v) => up({ region: { ...r, hour12: v } })} /></div>
        <div className="flex items-center justify-between px-4 h-12 text-sm"><span>Mostrar relógio no topo</span><Toggle on={r.showClock} onChange={(v) => up({ region: { ...r, showClock: v } })} /></div>
      </div>
      <div className="rounded-2xl bg-surface-2 p-4 text-sm"><p className="text-xs text-muted mb-1">Agora, nesse fuso</p><p className="font-medium capitalize">{sample}</p><p className="text-xs text-muted mt-2">Moeda: Real (R$) · Datas: dd/mm/aaaa</p></div>
    </div>
  );
}

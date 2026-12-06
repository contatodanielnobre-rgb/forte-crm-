/** Preferências de interface de cada usuário ("Personalizar"). Vale só para quem salvou. */

export const ACCENTS = {
  forte: { label: "Forte", base: "217 30 58", dark: "181 23 47", light: "231 78 107" },
  grafite: { label: "Grafite", base: "100 100 110", dark: "75 75 85", light: "140 140 150" },
  navy: { label: "Navy", base: "67 87 214", dark: "50 68 180", light: "105 124 235" },
  plum: { label: "Plum", base: "194 56 120", dark: "160 40 96", light: "218 96 152" },
  esmeralda: { label: "Esmeralda", base: "16 150 110", dark: "5 118 86", light: "52 190 142" },
  dourado: { label: "Dourado", base: "200 150 20", dark: "168 122 8", light: "232 190 70" },
} as const;
export type Accent = keyof typeof ACCENTS;

export const FONT_SIZES = { sm: { label: "Pequena", px: 14.5 }, md: { label: "Padrão", px: 16 }, lg: { label: "Grande", px: 17 }, xl: { label: "Extra grande", px: 18 } } as const;
export type FontSize = keyof typeof FONT_SIZES;

export const CONV_FIELDS = {
  atendente: "Atendente",
  empresa: "Empresa",
  tipo: "Tipo de contato (lead / cliente)",
  status: "Status do atendimento",
  tempo: "Tempo sem resposta",
  etiquetas: "Etiquetas",
  favorito: "Favorito",
} as const;
export type ConvField = keyof typeof CONV_FIELDS;
export const CONV_MAX = 5;

export const CONTACT_FIELDS = {
  nome: "Nome", empresa: "Empresa", telefone: "Telefone", email: "E-mail", responsavel: "Responsável",
  pipeline: "Pipeline (etapa e valor)", cliente: "Cliente (status e contrato)", atalhos: "Atalhos (abrir ficha / lead)", reunioes: "Últimas reuniões",
} as const;
export type ContactField = keyof typeof CONTACT_FIELDS;
export const CONTACT_TABS = { tarefas: "Aba Tarefas", historico: "Aba Histórico", financeiro: "Aba Financeiro" } as const;
export type ContactTab = keyof typeof CONTACT_TABS;

export const ACTIVITY_COLUMNS = {
  tarefa: "Tarefa", tipo: "Tipo", contato: "Contato", data: "Data e hora", responsavel: "Responsável", status: "Status", recorrencia: "Recorrência", conversa: "Conversa",
} as const;
export type ActivityColumn = keyof typeof ACTIVITY_COLUMNS;

export const TIMEZONES = [
  ["America/Fortaleza", "Fortaleza / Natal (UTC−3)"], ["America/Sao_Paulo", "Brasília / São Paulo (UTC−3)"], ["America/Manaus", "Manaus (UTC−4)"],
  ["America/Rio_Branco", "Rio Branco (UTC−5)"], ["America/Noronha", "Fernando de Noronha (UTC−2)"], ["Europe/Lisbon", "Lisboa"], ["America/New_York", "Nova York"],
] as const;

export type UiPrefs = {
  accent: Accent;
  fontSize: FontSize;
  collapsed: boolean;
  conv: ConvField[];
  contact: { fields: ContactField[]; tabs: ContactTab[] };
  activities: { view: "cards" | "tabela"; columns: { key: ActivityColumn; on: boolean }[] };
  region: { language: "pt-BR"; timeZone: string; hour12: boolean; showClock: boolean };
};

export const DEFAULT_PREFS: UiPrefs = {
  accent: "forte",
  fontSize: "md",
  collapsed: false,
  conv: ["atendente", "tipo", "status", "etiquetas", "favorito"],
  contact: { fields: Object.keys(CONTACT_FIELDS) as ContactField[], tabs: Object.keys(CONTACT_TABS) as ContactTab[] },
  activities: { view: "cards", columns: (Object.keys(ACTIVITY_COLUMNS) as ActivityColumn[]).map((key) => ({ key, on: key !== "recorrencia" })) },
  region: { language: "pt-BR", timeZone: "America/Fortaleza", hour12: false, showClock: true },
};

/** Junta o que foi salvo com o padrão, descartando valores que não existem mais. */
export function normalizePrefs(raw: unknown): UiPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<UiPrefs>;
  const d = DEFAULT_PREFS;
  const conv = Array.isArray(r.conv) ? r.conv.filter((k): k is ConvField => k in CONV_FIELDS).slice(0, CONV_MAX) : d.conv;
  const fields = Array.isArray(r.contact?.fields) ? r.contact.fields.filter((k): k is ContactField => k in CONTACT_FIELDS) : d.contact.fields;
  const tabs = Array.isArray(r.contact?.tabs) ? r.contact.tabs.filter((k): k is ContactTab => k in CONTACT_TABS) : d.contact.tabs;
  const savedCols = Array.isArray(r.activities?.columns) ? r.activities.columns.filter((c) => c && c.key in ACTIVITY_COLUMNS) : [];
  const columns = [...savedCols.map((c) => ({ key: c.key, on: !!c.on })), ...d.activities.columns.filter((c) => !savedCols.some((s) => s.key === c.key))];
  return {
    accent: r.accent && r.accent in ACCENTS ? r.accent : d.accent,
    fontSize: r.fontSize && r.fontSize in FONT_SIZES ? r.fontSize : d.fontSize,
    collapsed: typeof r.collapsed === "boolean" ? r.collapsed : d.collapsed,
    conv, contact: { fields, tabs },
    activities: { view: r.activities?.view === "tabela" ? "tabela" : "cards", columns },
    region: {
      language: "pt-BR",
      timeZone: typeof r.region?.timeZone === "string" && TIMEZONES.some(([z]) => z === r.region!.timeZone) ? r.region.timeZone : d.region.timeZone,
      hour12: !!r.region?.hour12,
      showClock: r.region?.showClock === undefined ? d.region.showClock : !!r.region.showClock,
    },
  };
}

export const PREFS_STORAGE = "forte-ui";

/** Aplica cor e tamanho de letra no <html>. Usado no cliente e (em forma de texto) no script anti-piscada. */
export function applyPrefsToDocument(p: Pick<UiPrefs, "accent" | "fontSize">) {
  const a = ACCENTS[p.accent] ?? ACCENTS.forte;
  const el = document.documentElement;
  el.style.setProperty("--brand", a.base);
  el.style.setProperty("--brand-600", a.dark);
  el.style.setProperty("--brand-400", a.light);
  el.style.fontSize = `${(FONT_SIZES[p.fontSize] ?? FONT_SIZES.md).px}px`;
}

/** Script executado antes da pintura: evita a tela piscar na cor padrão antes de aplicar a escolhida. */
export const PREFS_BOOT_SCRIPT = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_STORAGE)})||"null");if(!p)return;var A=${JSON.stringify(Object.fromEntries(Object.entries(ACCENTS).map(([k, v]) => [k, [v.base, v.dark, v.light]])))};var F=${JSON.stringify(Object.fromEntries(Object.entries(FONT_SIZES).map(([k, v]) => [k, v.px])))};var a=A[p.accent],e=document.documentElement;if(a){e.style.setProperty("--brand",a[0]);e.style.setProperty("--brand-600",a[1]);e.style.setProperty("--brand-400",a[2]);}if(F[p.fontSize])e.style.fontSize=F[p.fontSize]+"px";if(p.collapsed)e.setAttribute("data-sidebar","collapsed");}catch(_){}})();`;

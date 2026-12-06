"use client";
import * as React from "react";
import { applyPrefsToDocument, DEFAULT_PREFS, normalizePrefs, PREFS_STORAGE, type UiPrefs } from "@/lib/ui-prefs";
import { saveUiPrefsAction } from "@/app/(app)/actions";

type Ctx = { prefs: UiPrefs; setPrefs: (next: UiPrefs) => void; patch: (p: Partial<UiPrefs>) => void; customizeOpen: boolean; openCustomize: (section?: string) => void; closeCustomize: () => void; section: string };
const UiPrefsContext = React.createContext<Ctx | null>(null);

function persistLocal(p: UiPrefs) { try { localStorage.setItem(PREFS_STORAGE, JSON.stringify(p)); } catch { /* navegador sem storage: tudo bem */ } }

export function UiPrefsProvider({ initial, children }: { initial: UiPrefs; children: React.ReactNode }) {
  const [prefs, setState] = React.useState<UiPrefs>(initial);
  const [customizeOpen, setOpen] = React.useState(false);
  const [section, setSection] = React.useState("aparencia");

  React.useEffect(() => { applyPrefsToDocument(prefs); persistLocal(prefs); document.documentElement.toggleAttribute("data-sidebar", false); if (prefs.collapsed) document.documentElement.setAttribute("data-sidebar", "collapsed"); }, [prefs]);

  const save = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const setPrefs = React.useCallback((next: UiPrefs) => {
    const n = normalizePrefs(next);
    setState(n);
    if (save.current) clearTimeout(save.current);
    save.current = setTimeout(() => { saveUiPrefsAction(n).catch(() => {}); }, 300);
  }, []);
  const patch = React.useCallback((p: Partial<UiPrefs>) => setState((cur) => { const n = normalizePrefs({ ...cur, ...p }); if (save.current) clearTimeout(save.current); save.current = setTimeout(() => { saveUiPrefsAction(n).catch(() => {}); }, 300); return n; }), []);

  const value = React.useMemo<Ctx>(() => ({ prefs, setPrefs, patch, customizeOpen, section, openCustomize: (s?: string) => { if (s) setSection(s); setOpen(true); }, closeCustomize: () => setOpen(false) }), [prefs, setPrefs, patch, customizeOpen, section]);
  return <UiPrefsContext.Provider value={value}>{children}</UiPrefsContext.Provider>;
}

/** Preferências do usuário. Fora do app logado (ex.: portal do afiliado) devolve o padrão. */
export function useUiPrefs(): Ctx {
  const c = React.useContext(UiPrefsContext);
  return c ?? { prefs: DEFAULT_PREFS, setPrefs: () => {}, patch: () => {}, customizeOpen: false, openCustomize: () => {}, closeCustomize: () => {}, section: "aparencia" };
}

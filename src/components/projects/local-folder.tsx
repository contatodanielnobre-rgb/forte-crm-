"use client";
import * as React from "react";
import { FolderDown, FolderSync, Loader2, Download } from "lucide-react";
import { useToast } from "@/components/toast";

/**
 * Grava as pastas .MD dos projetos direto numa pasta do computador (ex.: C:\Cloudcode\Forte Company),
 * usando a File System Access API do Chrome/Edge. A pasta escolhida fica lembrada neste navegador.
 * Em navegadores sem suporte, oferece o download em .zip.
 */

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
};
type Picker = (o?: { id?: string; mode?: "readwrite"; startIn?: string }) => Promise<DirHandle>;

const DB = "forte-crm", STORE = "handles", KEY = "pasta-local";
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const tx = open.result.transaction(STORE, mode); const r = fn(tx.objectStore(STORE)); r.onsuccess = () => resolve(r.result as T); r.onerror = () => reject(r.error); };
  });
}
const loadHandle = () => idb<DirHandle | undefined>("readonly", (s) => s.get(KEY)).catch(() => undefined);
const storeHandle = (h: DirHandle) => idb("readwrite", (s) => s.put(h, KEY)).catch(() => undefined);

async function pickFolder() {
  const picker = (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
  if (!picker) throw new Error("UNSUPPORTED");
  const h = await picker({ id: "forte-company", mode: "readwrite", startIn: "documents" });
  await storeHandle(h);
  return h;
}

async function writeAll(root: DirHandle, files: { path: string; content: string }[], onProgress: (n: number) => void) {
  const dirs = new Map<string, FileSystemDirectoryHandle>([["", root]]);
  let n = 0;
  for (const f of files) {
    const parts = f.path.split("/");
    let cur = "", dir: FileSystemDirectoryHandle = root;
    for (const p of parts.slice(0, -1)) { cur = `${cur}/${p}`; dir = dirs.get(cur) ?? (await dir.getDirectoryHandle(p, { create: true })); dirs.set(cur, dir); }
    const fh = await dir.getFileHandle(parts.at(-1)!, { create: true });
    const w = await fh.createWritable(); await w.write(f.content); await w.close();
    onProgress(++n);
  }
}

export function LocalFolderButton({ cliente, label = "Gravar na pasta local", className = "btn-secondary btn-sm" }: { cliente: string; label?: string; className?: string }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [folder, setFolder] = React.useState<string | null>(null);
  const [supported, setSupported] = React.useState(true);
  React.useEffect(() => { setSupported("showDirectoryPicker" in window); loadHandle().then((h) => setFolder(h?.name ?? null)); }, []);
  const zip = `/api/projetos/arquivos?cliente=${encodeURIComponent(cliente)}&formato=zip`;

  const run = async (change = false) => {
    setBusy("Preparando…");
    try {
      let h = change ? undefined : await loadHandle();
      if (h && h.queryPermission && (await h.queryPermission({ mode: "readwrite" })) !== "granted") {
        if (!h.requestPermission || (await h.requestPermission({ mode: "readwrite" })) !== "granted") h = undefined;
      }
      if (!h) { toast.push("Escolha a pasta C:\\Cloudcode\\Forte Company no seu computador."); h = await pickFolder(); }
      setFolder(h.name);
      const r = await fetch(`/api/projetos/arquivos?cliente=${encodeURIComponent(cliente)}`, { cache: "no-store" });
      const j = (await r.json()) as { files?: { path: string; content: string }[]; error?: string };
      if (!r.ok || !j.files) throw new Error(j.error || "Não foi possível montar os arquivos.");
      await writeAll(h, j.files, (n) => setBusy(`Gravando ${n}/${j.files!.length}…`));
      toast.push(`${j.files.length} arquivo(s) gravado(s) em "${h.name}".`);
    } catch (e) {
      const err = e as Error;
      if (err.name === "AbortError") toast.push("Nenhuma pasta escolhida.", "error");
      else if (err.message === "UNSUPPORTED") { setSupported(false); toast.push("Este navegador não grava direto na pasta. Use o Chrome ou o Edge, ou baixe o .zip.", "error"); }
      else toast.push(err.message, "error");
    } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {supported && <button type="button" className={className} disabled={!!busy} onClick={() => run()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <FolderDown size={14} />}{busy ?? label}</button>}
      {supported && folder && !busy && <button type="button" className="btn-ghost btn-sm" title="Escolher outra pasta" onClick={() => run(true)}><FolderSync size={14} />Pasta: {folder}</button>}
      <a className="btn-ghost btn-sm" href={zip}><Download size={14} />Baixar .zip</a>
    </div>
  );
}

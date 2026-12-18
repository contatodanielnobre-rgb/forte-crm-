import "server-only";
import { db, t } from "@/db";
import { getSetting } from "@/lib/bootstrap";
import { accessToken, googleConfigured, NotConnected } from "./calendar";
import { buildAllProjectFiles } from "@/lib/projects/docs";
import { claudeSystemPrompt } from "@/lib/claude/personality-store";

/**
 * Backup das pastas dos projetos no Google Drive do administrador que ativou o backup.
 * Escopo drive.file: o CRM só vê e altera o que ele mesmo criou (pasta "Forte Company — Backup do CRM").
 * Cada backup atualiza os arquivos existentes (mesmo nome, mesma pasta) em vez de duplicar.
 */

export const DRIVE_BACKUP_KEY = "drive_backup";
export const DRIVE_ROOT_NAME = "Forte Company — Backup do CRM";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";

export type DriveBackupSettings = {
  enabled: boolean; // backup automático diário (rotina das 8h)
  userId: string | null; // conta Google usada (usuário do CRM que ativou)
  rootId: string | null;
  lastRunAt: string | null;
  lastResult: string | null;
  lastError: string | null;
};
const DEFAULTS: DriveBackupSettings = { enabled: false, userId: null, rootId: null, lastRunAt: null, lastResult: null, lastError: null };

export async function getDriveBackupSettings() { return { ...DEFAULTS, ...(await getSetting<Partial<DriveBackupSettings>>(DRIVE_BACKUP_KEY, {})) }; }
export async function saveDriveBackupSettings(patch: Partial<DriveBackupSettings>) {
  const value = { ...(await getDriveBackupSettings()), ...patch };
  await db.insert(t.settings).values({ key: DRIVE_BACKUP_KEY, value }).onConflictDoUpdate({ target: t.settings.key, set: { value } });
  return value;
}

class DriveError extends Error { constructor(msg: string, public status: number) { super(msg); } }

function friendly(status: number, message: string) {
  if (status === 401 || (status === 403 && /insufficient|scope|permission/i.test(message))) return "A conta Google não liberou o Google Drive para o CRM. Em Meu perfil, clique em \"Trocar conta / reconectar\" e marque a permissão do Drive.";
  if (status === 403 && /quota|storage/i.test(message)) return "O armazenamento do Google Drive está cheio. Libere espaço no Drive e tente de novo.";
  return message;
}

async function drive<T>(token: string, method: string, url: string, init: { body?: BodyInit; contentType?: string } = {}): Promise<T> {
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, ...(init.contentType ? { "content-type": init.contentType } : {}) }, body: init.body, cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const m = (j as { error?: { message?: string } }).error?.message || `Google Drive HTTP ${r.status}`; throw new DriveError(friendly(r.status, m), r.status); }
  return j as T;
}

const q = (v: string) => v.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

async function findChild(token: string, parentId: string, name: string, folder: boolean) {
  const query = `name='${q(name)}' and '${q(parentId)}' in parents and trashed=false and mimeType${folder ? "=" : "!="}'${FOLDER}'`;
  const r = await drive<{ files: { id: string }[] }>(token, "GET", `${API}/files?${new URLSearchParams({ q: query, fields: "files(id)", pageSize: "1", spaces: "drive" })}`);
  return r.files[0]?.id ?? null;
}

async function ensureFolder(token: string, name: string, parentId: string | null, cache: Map<string, string>) {
  const key = `${parentId ?? "root"}/${name}`;
  const hit = cache.get(key); if (hit) return hit;
  let id = await findChild(token, parentId ?? "root", name, true);
  if (!id) id = (await drive<{ id: string }>(token, "POST", `${API}/files?fields=id`, { body: JSON.stringify({ name, mimeType: FOLDER, parents: parentId ? [parentId] : undefined }), contentType: "application/json" })).id;
  cache.set(key, id);
  return id;
}

async function upsertFile(token: string, parentId: string, name: string, content: string) {
  const existing = await findChild(token, parentId, name, false);
  if (existing) { await drive(token, "PATCH", `${UPLOAD}/files/${existing}?uploadType=media&fields=id`, { body: content, contentType: "text/markdown; charset=UTF-8" }); return "atualizado" as const; }
  const boundary = `forte${Date.now().toString(36)}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parentId], mimeType: "text/markdown" })}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  await drive(token, "POST", `${UPLOAD}/files?uploadType=multipart&fields=id`, { body, contentType: `multipart/related; boundary=${boundary}` });
  return "criado" as const;
}

async function rootFolder(token: string, cfg: DriveBackupSettings) {
  if (cfg.rootId) {
    try { const f = await drive<{ id: string; trashed?: boolean }>(token, "GET", `${API}/files/${cfg.rootId}?fields=id,trashed`); if (!f.trashed) return f.id; }
    catch (e) { if (!(e instanceof DriveError) || (e.status !== 404 && e.status !== 403)) throw e; }
  }
  const id = await ensureFolder(token, DRIVE_ROOT_NAME, null, new Map());
  if (id !== cfg.rootId) await saveDriveBackupSettings({ rootId: id });
  return id;
}

export type BackupResult = { projects: number; created: number; updated: number; folderUrl: string };

/** Envia as pastas dos projetos para o Drive. Sem clientIds: todos os clientes reais. Lança erro com mensagem amigável. */
export async function backupProjectsToDrive(opts: { userId: string; clientIds?: string[] }): Promise<BackupResult> {
  if (!googleConfigured()) throw new Error("O Google ainda não está configurado no CRM (GOOGLE_CLIENT_ID/SECRET).");
  let token: string;
  try { token = (await accessToken(opts.userId)).token; }
  catch (e) { if (e instanceof NotConnected) throw new Error("Conecte sua conta Google em Meu perfil para fazer o backup no Drive."); throw e; }
  const cfg = await getDriveBackupSettings();
  const started = new Date();
  try {
    const root = await rootFolder(token, cfg);
    const { projects, index } = await buildAllProjectFiles(db as never, await claudeSystemPrompt(), { clientIds: opts.clientIds });
    const cache = new Map<string, string>();
    let created = 0, updated = 0;
    const count = (r: "criado" | "atualizado") => (r === "criado" ? created++ : updated++);
    if (!opts.clientIds) count(await upsertFile(token, root, "PROJETOS.md", index));
    for (const p of projects) {
      const projectId = await ensureFolder(token, p.dir, root, cache);
      for (const f of p.files) {
        const parts = f.path.split("/");
        let parent = projectId;
        for (const dir of parts.slice(0, -1)) parent = await ensureFolder(token, dir, parent, cache);
        count(await upsertFile(token, parent, parts.at(-1)!, f.content));
      }
    }
    const result = { projects: projects.length, created, updated, folderUrl: `https://drive.google.com/drive/folders/${root}` };
    await saveDriveBackupSettings({ userId: opts.userId, lastRunAt: started.toISOString(), lastResult: `${result.projects} projeto(s): ${created} arquivo(s) criado(s), ${updated} atualizado(s).`, lastError: null });
    return result;
  } catch (e) {
    await saveDriveBackupSettings({ lastRunAt: started.toISOString(), lastError: String((e as Error).message).slice(0, 300) });
    throw e;
  }
}

/** Backup automático diário (chamado pela rotina das 8h). Só roda se o Daniel ligou. Nunca lança erro. */
export async function runScheduledDriveBackup() {
  const cfg = await getDriveBackupSettings();
  if (!cfg.enabled || !cfg.userId) return { skipped: true };
  const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" });
  if (cfg.lastRunAt && new Date(cfg.lastRunAt).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" }) === today && !cfg.lastError) return { skipped: true, reason: "já feito hoje" };
  try { return await backupProjectsToDrive({ userId: cfg.userId }); }
  catch (e) { return { error: (e as Error).message }; }
}

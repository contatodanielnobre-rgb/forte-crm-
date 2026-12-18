import "server-only";
import { db } from "@/db";
import { createId } from "@/lib/id";
import { getSetting } from "@/lib/bootstrap";
import { setSetting } from "@/lib/chat/settings-store";
import { intakeLead } from "@/lib/services/lead-intake";
import { notifyManagers } from "@/lib/notify";
import type { OsDb } from "@/lib/os/service";
import { normalizePhantomRow, rowsFromResultObject, fileUrlsFromResultObject, type PhantomRow, type NormalizedProspect } from "./normalize";
import { importToProspects, PHANTOM_SOURCE, type ImportResult } from "./import";

/** Phantombuster → FORTE CRM.
 *  Dois caminhos: (1) webhook que o Phantombuster chama ao terminar cada execução; (2) "Sincronizar agora", que busca
 *  pela API v2 os resultados dos Phantoms escolhidos. API: https://hub.phantombuster.com/docs/api
 *  Nada é enviado a ninguém: os perfis só entram na Prospecção (ou no Pipeline) para a equipe abordar. */

const API = "https://api.phantombuster.com/api/v2";
const KEY = "phantombuster";

export type PhantomDestination = "prospeccao" | "pipeline";
export type PhantomSync = { at: string; via: "webhook" | "manual"; agent?: string; error?: string } & Partial<ImportResult>;
export type PhantomSettings = {
  apiKey: string | null; webhookSecret: string; destination: PhantomDestination; ownerId: string | null; segment: string;
  agentIds: string[]; lastSync: PhantomSync | null;
};

export async function getPhantomSettings(): Promise<PhantomSettings> {
  const s = await getSetting<Partial<PhantomSettings>>(KEY, {});
  const cfg: PhantomSettings = {
    apiKey: s.apiKey ?? null, webhookSecret: s.webhookSecret ?? "", destination: s.destination === "pipeline" ? "pipeline" : "prospeccao",
    ownerId: s.ownerId ?? null, segment: s.segment || "Prospecção ativa", agentIds: Array.isArray(s.agentIds) ? s.agentIds : [], lastSync: s.lastSync ?? null,
  };
  if (!cfg.webhookSecret) { cfg.webhookSecret = createId(32); await setSetting(KEY, cfg); }
  return cfg;
}
export async function savePhantomSettings(patch: Partial<PhantomSettings>) {
  await setSetting(KEY, { ...(await getPhantomSettings()), ...patch });
}
export const maskKey = (k: string | null) => (k ? `${k.slice(0, 4)}…${k.slice(-4)}` : null);

async function pb<T>(path: string, apiKey: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { "X-Phantombuster-Key": apiKey, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (r.status === 401 || r.status === 403) throw new Error("O Phantombuster recusou a chave da API. Confira a chave em Workspace settings → API keys.");
  if (!r.ok) throw new Error(`Phantombuster respondeu ${r.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text) as T; } catch { return text as T; }
}

export type PhantomAgent = { id: string; name: string; script: string | null; lastEndedAt: string | null; lastEndType: string | null };
export async function listAgents(apiKey: string): Promise<PhantomAgent[]> {
  const raw = await pb<unknown>("/agents/fetch-all", apiKey);
  const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { data?: unknown })?.data) ? (raw as { data: unknown[] }).data : [];
  return (arr as Record<string, unknown>[]).map((a) => ({
    id: String(a.id), name: String(a.name ?? a.id), script: typeof a.script === "string" ? a.script : null,
    lastEndedAt: a.lastEndedAt ? new Date(Number(a.lastEndedAt) || String(a.lastEndedAt)).toISOString() : null,
    lastEndType: typeof a.lastEndType === "string" ? a.lastEndType : null,
  }));
}

async function fetchJsonRows(url: string): Promise<PhantomRow[]> {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!r.ok) return [];
  try { return rowsFromResultObject(await r.json()); } catch { return []; }
}

/** Todos os resultados acumulados do Phantom (arquivo result.json) e, se não houver, os da última execução. */
export async function fetchAgentRows(apiKey: string, agentId: string): Promise<PhantomRow[]> {
  const agent = await pb<Record<string, unknown>>(`/agents/fetch?id=${encodeURIComponent(agentId)}`, apiKey);
  const agentFolder = typeof agent.s3Folder === "string" ? agent.s3Folder : null;
  let orgFolder = typeof agent.orgS3Folder === "string" ? agent.orgS3Folder : null;
  if (!orgFolder && agentFolder) {
    const org = await pb<Record<string, unknown>>("/orgs/fetch", apiKey).catch(() => ({} as Record<string, unknown>));
    orgFolder = [org.s3Folder, org.orgS3Folder].find((x): x is string => typeof x === "string") ?? null;
  }
  if (agentFolder && orgFolder) {
    const rows = await fetchJsonRows(`https://phantombuster.s3.amazonaws.com/${orgFolder}/${agentFolder}/result.json`);
    if (rows.length) return rows;
  }
  // plano B: objeto de resultado da execução mais recente
  const list = await pb<unknown>(`/containers/fetch-all?agentId=${encodeURIComponent(agentId)}`, apiKey).catch(() => []);
  const containers = (Array.isArray(list) ? list : (list as { containers?: unknown[] })?.containers ?? []) as Record<string, unknown>[];
  const last = containers.find((c) => c.status === "finished") ?? containers[0];
  if (!last?.id) return [];
  return rowsFromContainer(apiKey, String(last.id));
}

async function rowsFromContainer(apiKey: string, containerId: string): Promise<PhantomRow[]> {
  const r = await pb<Record<string, unknown>>(`/containers/fetch-result-object?id=${encodeURIComponent(containerId)}`, apiKey).catch(() => ({} as Record<string, unknown>));
  return rowsFromResultRaw(r.resultObject);
}

async function rowsFromResultRaw(raw: unknown): Promise<PhantomRow[]> {
  const files = fileUrlsFromResultObject(raw);
  for (const f of files) { const rows = await fetchJsonRows(f); if (rows.length) return rows; }
  return files.length ? [] : rowsFromResultObject(raw);
}

/** Grava as linhas no destino configurado e registra o resultado. */
export async function importRows(rows: PhantomRow[], via: PhantomSync["via"], agent?: string): Promise<ImportResult> {
  const cfg = await getPhantomSettings();
  const items = rows.map(normalizePhantomRow).filter((x): x is NormalizedProspect => !!x);
  let res: ImportResult;
  if (cfg.destination === "pipeline") {
    res = { received: items.length, created: 0, updated: 0, skipped: rows.length - items.length };
    for (const it of items) {
      if (!it.phone && !it.email) { res.skipped++; continue; } // o Pipeline exige WhatsApp ou e-mail
      try {
        const r = await intakeLead({ name: it.name, phone: it.phone, email: it.email, company: it.company, message: it.notes, source: PHANTOM_SOURCE, campaign: it.platform }, { silent: true });
        if (r.duplicated) res.updated++; else res.created++;
      } catch { res.skipped++; }
    }
  } else {
    res = await importToProspects(db as unknown as OsDb, items, { ownerId: cfg.ownerId, segment: cfg.segment });
    res.skipped += rows.length - items.length;
  }
  await savePhantomSettings({ lastSync: { at: new Date().toISOString(), via, agent, ...res } });
  if (res.created > 0) {
    const where = cfg.destination === "pipeline" ? "/pipeline" : "/prospeccao";
    await notifyManagers(`Phantombuster: ${res.created} ${res.created === 1 ? "novo contato" : "novos contatos"}`, `${agent ? `${agent} · ` : ""}entraram na ${cfg.destination === "pipeline" ? "primeira etapa do Pipeline" : "Prospecção"}${res.updated ? `; ${res.updated} já existiam` : ""}.`, where, "success");
  }
  return res;
}

export async function syncNow(agentIds?: string[]): Promise<ImportResult & { agents: number }> {
  const cfg = await getPhantomSettings();
  if (!cfg.apiKey) throw new Error("Cadastre a chave da API do Phantombuster primeiro.");
  const ids = agentIds?.length ? agentIds : cfg.agentIds;
  if (!ids.length) throw new Error("Escolha ao menos um Phantom para sincronizar.");
  const total: ImportResult & { agents: number } = { received: 0, created: 0, updated: 0, skipped: 0, agents: 0 };
  for (const id of ids) {
    try {
      const r = await importRows(await fetchAgentRows(cfg.apiKey, id), "manual", id);
      total.received += r.received; total.created += r.created; total.updated += r.updated; total.skipped += r.skipped; total.agents++;
    } catch (e) {
      await savePhantomSettings({ lastSync: { at: new Date().toISOString(), via: "manual", agent: id, error: (e as Error).message } });
      throw e;
    }
  }
  await savePhantomSettings({ lastSync: { at: new Date().toISOString(), via: "manual", agent: `${total.agents} Phantom(s)`, received: total.received, created: total.created, updated: total.updated, skipped: total.skipped } });
  return total;
}

/** Corpo que o Phantombuster manda ao terminar uma execução (docs: "Using webhooks"). */
export async function handleWebhook(payload: Record<string, unknown>) {
  const agent = typeof payload.agentName === "string" ? payload.agentName : typeof payload.agentId === "string" ? payload.agentId : undefined;
  try {
    if (payload.exitCode !== undefined && Number(payload.exitCode) !== 0 && !payload.resultObject) {
      await savePhantomSettings({ lastSync: { at: new Date().toISOString(), via: "webhook", agent, error: `O Phantom terminou com erro (${String(payload.exitMessage ?? payload.exitCode)}).` } });
      return;
    }
    let rows = await rowsFromResultRaw(payload.resultObject);
    const cfg = await getPhantomSettings();
    if (!rows.length && cfg.apiKey) {
      if (typeof payload.containerId === "string" || typeof payload.containerId === "number") rows = await rowsFromContainer(cfg.apiKey, String(payload.containerId));
      if (!rows.length && payload.agentId) rows = await fetchAgentRows(cfg.apiKey, String(payload.agentId));
    }
    await importRows(rows, "webhook", agent);
  } catch (e) {
    console.error("phantombuster webhook", e);
    await savePhantomSettings({ lastSync: { at: new Date().toISOString(), via: "webhook", agent, error: (e as Error).message } });
  }
}

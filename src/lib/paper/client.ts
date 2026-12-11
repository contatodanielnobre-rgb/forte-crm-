/* Paper (paper.design): o CRM conversa com o servidor MCP remoto do Paper (https://mcp.paper.design).
   O Paper não tem API REST pública; o caminho oficial para sistemas e agentes é o MCP.
   - Conexão: OAuth 2.1 com registro dinâmico do cliente + PKCE (login.paper.design). Uma conta Paper para a agência inteira.
   - Tokens: guardados criptografados na tabela settings (chave "paper").
   - Uso: listar os artboards do arquivo aberto, gerar prévias e exportar PNG para as Aprovações.
   Os nomes dos parâmetros das ferramentas são lidos do próprio servidor (tools/list), para não quebrar se o Paper mudar. */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { seal, unseal } from "@/lib/google/calendar";

export const PAPER_MCP = process.env.PAPER_MCP_URL || "https://mcp.paper.design";
const AUTH_BASE = "https://login.paper.design";
const AUTHORIZE = `${AUTH_BASE}/oauth2/authorize`;
const TOKEN = `${AUTH_BASE}/oauth2/token`;
const REGISTER = `${AUTH_BASE}/oauth2/register`;
const REVOKE = `${AUTH_BASE}/oauth2/revoke`;
const SCOPES = "openid email profile offline_access";

export const paperRedirectUri = (origin: string) => `${process.env.APP_URL?.replace(/\/$/, "") || origin}/api/paper/callback`;

/* ───────────── armazenamento ───────────── */
interface Stored {
  clientId?: string; clientRedirect?: string;
  refresh?: string; access?: string; expiresAt?: number;
  email?: string | null; connectedAt?: string; connectedBy?: string;
  fileRef?: string | null; lastError?: string | null;
}
async function load(): Promise<Stored> {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "paper"));
  return (row?.value ?? {}) as Stored;
}
async function save(patch: Partial<Stored>) {
  const value = { ...(await load()), ...patch };
  await db.insert(t.settings).values({ key: "paper", value }).onConflictDoUpdate({ target: t.settings.key, set: { value } });
  return value;
}

export interface PaperStatus { connected: boolean; email: string | null; connectedAt: string | null; fileRef: string | null; lastError: string | null }
export async function paperStatus(): Promise<PaperStatus> {
  const s = await load();
  return { connected: !!s.refresh || !!s.access, email: s.email ?? null, connectedAt: s.connectedAt ?? null, fileRef: s.fileRef ?? null, lastError: s.lastError ?? null };
}
export async function setFileRef(ref: string | null) { await save({ fileRef: ref?.trim() || null }); }

/* ───────────── OAuth ───────────── */
type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string };

/** registra o FORTE CRM como cliente no Paper (uma vez por endereço de retorno) */
async function clientId(redirectUri: string) {
  const s = await load();
  if (s.clientId && s.clientRedirect === redirectUri) return s.clientId;
  const r = await fetch(REGISTER, {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "FORTE CRM", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: SCOPES }),
  });
  const j = (await r.json().catch(() => ({}))) as { client_id?: string; error_description?: string; error?: string };
  if (!r.ok || !j.client_id) throw new Error(j.error_description || j.error || `Paper recusou o registro (HTTP ${r.status})`);
  await save({ clientId: j.client_id, clientRedirect: redirectUri });
  return j.client_id;
}

export const newVerifier = () => randomBytes(32).toString("base64url");
const challenge = (v: string) => createHash("sha256").update(v).digest("base64url");

export async function paperAuthUrl(redirectUri: string, state: string, verifier: string) {
  const u = new URL(AUTHORIZE);
  u.search = new URLSearchParams({
    client_id: await clientId(redirectUri), redirect_uri: redirectUri, response_type: "code", scope: SCOPES, state,
    code_challenge: challenge(verifier), code_challenge_method: "S256", resource: PAPER_MCP, prompt: "consent",
  }).toString();
  return u.toString();
}

async function tokenRequest(body: Record<string, string>) {
  const s = await load();
  if (!s.clientId) throw new Error("Conexão com o Paper não iniciada.");
  const r = await fetch(TOKEN, { method: "POST", cache: "no-store", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: s.clientId, resource: PAPER_MCP, ...body }) });
  const j = (await r.json().catch(() => ({}))) as TokenResponse;
  if (!r.ok || j.error || !j.access_token) throw new Error(j.error_description || j.error || `Paper OAuth HTTP ${r.status}`);
  return j as TokenResponse & { access_token: string };
}

function emailFromIdToken(idToken?: string) {
  try { return idToken ? ((JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()) as { email?: string }).email ?? null) : null; } catch { return null; }
}

export async function connectPaper(code: string, redirectUri: string, verifier: string, userId: string) {
  const tk = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
  const old = await load();
  await save({
    access: seal(tk.access_token), refresh: tk.refresh_token ? seal(tk.refresh_token) : old.refresh,
    expiresAt: Date.now() + ((tk.expires_in ?? 3600) - 60) * 1000, email: emailFromIdToken(tk.id_token) ?? old.email ?? null,
    connectedAt: new Date().toISOString(), connectedBy: userId, lastError: null,
  });
}

export async function disconnectPaper() {
  const s = await load();
  if (s.refresh && s.clientId) {
    try { await fetch(REVOKE, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: unseal(s.refresh), client_id: s.clientId, token_type_hint: "refresh_token" }) }); } catch { /* melhor esforço */ }
  }
  await save({ access: undefined, refresh: undefined, expiresAt: undefined, email: null, connectedAt: undefined, lastError: null });
}

export class PaperNotConnected extends Error { constructor() { super("O Paper não está conectado. Conecte em Configurações → Integrações."); } }

async function accessToken(force = false) {
  const s = await load();
  if (!s.access && !s.refresh) throw new PaperNotConnected();
  if (!force && s.access && s.expiresAt && s.expiresAt > Date.now()) return unseal(s.access);
  if (!s.refresh) throw new PaperNotConnected();
  try {
    const tk = await tokenRequest({ grant_type: "refresh_token", refresh_token: unseal(s.refresh) });
    await save({ access: seal(tk.access_token), refresh: tk.refresh_token ? seal(tk.refresh_token) : s.refresh, expiresAt: Date.now() + ((tk.expires_in ?? 3600) - 60) * 1000, lastError: null });
    return tk.access_token;
  } catch (e) {
    await save({ lastError: `Reconecte o Paper: ${(e as Error).message}` });
    throw e;
  }
}

/* ───────────── MCP (Streamable HTTP) ───────────── */
export interface McpTool { name: string; description?: string; inputSchema?: { properties?: Record<string, unknown>; required?: string[] } }
export type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string } | { type: string; [k: string]: unknown };
export interface McpResult { content?: McpContent[]; isError?: boolean; structuredContent?: unknown }

/** lê a resposta JSON-RPC: o servidor pode responder em JSON ou em SSE */
async function readRpc(r: Response, id: number) {
  const type = r.headers.get("content-type") ?? "";
  const raw = await r.text();
  const messages: { id?: number; result?: unknown; error?: { message?: string } }[] = [];
  if (type.includes("text/event-stream")) {
    for (const block of raw.split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (data) try { messages.push(JSON.parse(data)); } catch { /* ignora pedaços que não são JSON */ }
    }
  } else if (raw) {
    const j = JSON.parse(raw);
    messages.push(...(Array.isArray(j) ? j : [j]));
  }
  const m = messages.find((x) => x.id === id);
  if (!m) throw new Error("O Paper não respondeu ao pedido.");
  if (m.error) throw new Error(m.error.message || "O Paper recusou o pedido.");
  return m.result;
}

export class PaperSession {
  private seq = 0;
  private sessionId: string | null = null;
  private tools: McpTool[] | null = null;
  private constructor(private token: string) {}

  static async open() {
    let s = new PaperSession(await accessToken());
    try { await s.init(); } catch (e) {
      if ((e as { status?: number }).status !== 401) throw e;
      s = new PaperSession(await accessToken(true));
      await s.init();
    }
    // arquivo escolhido em Configurações (quando o Paper oferece uma ferramenta para abrir arquivos)
    const { fileRef } = await load();
    if (fileRef) await s.openFile(fileRef).catch((e) => console.error("[paper] abrir arquivo", (e as Error).message));
    return s;
  }

  private async post(body: object, expect: boolean) {
    const r = await fetch(PAPER_MCP, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(45_000),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.token}`, "mcp-protocol-version": "2025-06-18", ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}) },
      body: JSON.stringify(body),
    });
    if (r.status === 401) throw Object.assign(new Error("O Paper pediu login de novo."), { status: 401 });
    if (!r.ok && r.status !== 202) throw new Error(`O Paper respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
    this.sessionId = r.headers.get("mcp-session-id") ?? this.sessionId;
    return expect ? r : null;
  }
  private async rpc<T>(method: string, params: object = {}) {
    const id = ++this.seq;
    const r = await this.post({ jsonrpc: "2.0", id, method, params }, true);
    return (await readRpc(r!, id)) as T;
  }
  private async init() {
    await this.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "forte-crm", version: "1.0.0" } });
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, false);
  }

  async listTools() {
    if (this.tools) return this.tools;
    const all: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.rpc<{ tools: McpTool[]; nextCursor?: string }>("tools/list", cursor ? { cursor } : {});
      all.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor && all.length < 500);
    return (this.tools = all);
  }
  async has(name: string) { return (await this.listTools()).some((x) => x.name === name); }

  async call(name: string, args: Record<string, unknown> = {}) {
    const res = await this.rpc<McpResult>("tools/call", { name, arguments: args });
    if (res.isError) throw new Error(textOf(res) || `A ferramenta ${name} do Paper falhou.`);
    return res;
  }

  /** monta os argumentos com os nomes que a ferramenta realmente usa (nodeId / nodeIds / id…) */
  async argsFor(name: string, wanted: { nodeId?: string; scale?: number; format?: string; ref?: string }) {
    const tool = (await this.listTools()).find((x) => x.name === name);
    const props = Object.keys(tool?.inputSchema?.properties ?? {});
    const out: Record<string, unknown> = {};
    const pick = (...names: string[]) => props.find((p) => names.includes(p));
    if (wanted.nodeId) {
      const single = pick("nodeId", "node_id", "id", "artboardId", "frameId");
      const many = pick("nodeIds", "node_ids", "ids", "nodes", "artboardIds");
      if (single) out[single] = wanted.nodeId;
      else if (many) out[many] = many === "nodes" ? [{ id: wanted.nodeId }] : [wanted.nodeId];
      else out.nodeId = wanted.nodeId;
    }
    if (wanted.scale && pick("scale")) out.scale = wanted.scale;
    if (wanted.format && pick("format")) out.format = wanted.format;
    if (wanted.ref) {
      const req = tool?.inputSchema?.required ?? [];
      const key = pick("url", "fileUrl", "file_url", "fileId", "file_id", "id", "name", "query") ?? req[0] ?? props[0] ?? "url";
      out[key] = wanted.ref;
    }
    return out;
  }

  private async openFile(ref: string) {
    const tools = await this.listTools();
    const opener = tools.find((x) => /^(open_file|switch_file|set_active_file|open_document)$/.test(x.name)) ?? tools.find((x) => /open.*file/i.test(x.name));
    if (!opener) return;
    await this.call(opener.name, await this.argsFor(opener.name, { ref }));
  }

  /** os artboards do arquivo aberto no Paper */
  async artboards(): Promise<{ id: string; name: string; width?: number; height?: number }[]> {
    const info = await this.call("get_basic_info");
    return parseArtboards(info);
  }

  /** imagem do artboard; tenta "export" em PNG e cai para "get_screenshot" */
  async image(nodeId: string, scale: 1 | 2): Promise<{ data: Buffer; mimeType: string } | null> {
    const attempts: [string, Record<string, unknown>][] = [];
    if (scale === 2 && (await this.has("export"))) attempts.push(["export", await this.argsFor("export", { nodeId, format: "png", scale })]);
    if (await this.has("get_screenshot")) attempts.push(["get_screenshot", await this.argsFor("get_screenshot", { nodeId, scale })]);
    for (const [name, args] of attempts) {
      try {
        const img = await imageOf(await this.call(name, args));
        if (img) return img;
      } catch (e) { console.error(`[paper] ${name}`, (e as Error).message); }
    }
    return null;
  }

  async raw(name: string) { return this.call(name); }
}

/* ───────────── leitura das respostas ───────────── */
export const textOf = (r: McpResult) => (r.content ?? []).filter((c): c is { type: "text"; text: string } => c.type === "text").map((c) => c.text).join("\n");

async function imageOf(r: McpResult): Promise<{ data: Buffer; mimeType: string } | null> {
  for (const c of r.content ?? []) {
    if (c.type === "image" && typeof c.data === "string") return { data: Buffer.from(c.data, "base64"), mimeType: String(c.mimeType || "image/png") };
    // recursos embutidos (blob) ou links para baixar
    const res = (c as { resource?: { blob?: string; mimeType?: string; uri?: string } }).resource;
    if (res?.blob && res.mimeType?.startsWith("image/")) return { data: Buffer.from(res.blob, "base64"), mimeType: res.mimeType };
    const uri = res?.uri ?? (c as { uri?: string }).uri;
    if (uri && /^https:\/\//.test(uri)) {
      const d = await fetch(uri, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
      const type = d.headers.get("content-type") ?? "";
      if (d.ok && type.startsWith("image/")) return { data: Buffer.from(await d.arrayBuffer()), mimeType: type.split(";")[0] };
    }
  }
  // texto com data URL ou link
  const txt = textOf(r);
  const dataUrl = /data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)/.exec(txt);
  if (dataUrl) return { data: Buffer.from(dataUrl[2], "base64"), mimeType: dataUrl[1] };
  const link = /https:\/\/[^\s"')]+\.(?:png|jpe?g|webp)(?:\?[^\s"')]*)?/i.exec(txt);
  if (link) {
    const d = await fetch(link[0], { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (d.ok) return { data: Buffer.from(await d.arrayBuffer()), mimeType: (d.headers.get("content-type") ?? "image/png").split(";")[0] };
  }
  return null;
}

type Board = { id: string; name: string; width?: number; height?: number };
/** get_basic_info devolve texto (às vezes JSON). Procura a lista de artboards nos dois formatos. */
export function parseArtboards(r: McpResult): Board[] {
  const found = new Map<string, Board>();
  const walk = (v: unknown, inBoards: boolean) => {
    if (Array.isArray(v)) { v.forEach((x) => walk(x, inBoards)); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const id = o.id ?? o.nodeId ?? o.node_id;
    const type = String(o.type ?? o.kind ?? "").toLowerCase();
    if ((typeof id === "string" || typeof id === "number") && typeof o.name === "string" && (inBoards || /artboard|frame/.test(type))) {
      found.set(String(id), { id: String(id), name: o.name, width: num(o.width), height: num(o.height) });
    }
    for (const [k, x] of Object.entries(o)) walk(x, inBoards || /artboard/i.test(k));
  };
  if (r.structuredContent) walk(r.structuredContent, false);
  const txt = textOf(r);
  for (const chunk of jsonChunks(txt)) walk(chunk, false);
  if (!found.size) {
    // formato de texto: linhas como `- "Post 01" (id: 1-23, 1080x1350)` ou `1-23: Post 01`
    for (const line of txt.split(/\r?\n/)) {
      const m = /(?:id[:=]\s*["']?([\w:.-]+)["']?)/i.exec(line);
      const name = /["“]([^"”]+)["”]/.exec(line)?.[1] ?? /name[:=]\s*([^,()\n]+)/i.exec(line)?.[1]?.trim();
      const size = /(\d{2,5})\s*[x×]\s*(\d{2,5})/.exec(line);
      if (m && name) found.set(m[1], { id: m[1], name, width: size ? +size[1] : undefined, height: size ? +size[2] : undefined });
    }
  }
  return [...found.values()];
}
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : undefined);
function jsonChunks(txt: string): unknown[] {
  try { return [JSON.parse(txt)]; } catch { /* procura pedaços */ }
  const out: unknown[] = [];
  const re = /```(?:json)?\s*([\s\S]*?)```/g;
  for (let m; (m = re.exec(txt));) try { out.push(JSON.parse(m[1])); } catch { /* ignora */ }
  return out;
}

/** tamanho da imagem lendo o cabeçalho (PNG, JPEG, WEBP) */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

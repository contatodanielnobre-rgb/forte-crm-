// Cloudflare R2 pela API S3 (assinatura SigV4 própria, sem dependências). Funciona no Deno das funções do Supabase e no Node.
// Chaves em segredos: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET. Endereço no estilo de caminho.
// Cópia idêntica em kreator-ai/supabase/functions/_shared e forte-crm-admin/creator/supabase/functions/_shared.

// deno-lint-ignore no-explicit-any
const env = (k: string): string => ((globalThis as any).Deno?.env.get(k) ?? (globalThis as any).process?.env?.[k] ?? "") as string;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (d: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(d)));
async function hmac(key: Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const esc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const escPath = (p: string) => p.split("/").map(esc).join("/");

export const r2Ready = () => !!(env("R2_ACCOUNT_ID") && env("R2_ACCESS_KEY_ID") && env("R2_SECRET_ACCESS_KEY") && env("R2_BUCKET"));
const host = () => `${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`;
const bucket = () => env("R2_BUCKET");
export const r2Host = () => `https://${host()}`;

async function key(date: string) {
  let k = await hmac(enc.encode("AWS4" + env("R2_SECRET_ACCESS_KEY")), date);
  for (const part of ["auto", "s3", "aws4_request"]) k = await hmac(k, part);
  return k;
}
const stamp = () => new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");

/** pedido assinado pelo cabeçalho Authorization */
async function call(method: string, objectKey: string, opts: { query?: Record<string, string>; headers?: Record<string, string>; body?: BodyInit | null } = {}) {
  const t = stamp(), day = t.slice(0, 8);
  const uri = objectKey ? `/${bucket()}/${escPath(objectKey)}` : `/${bucket()}`;
  const query = Object.entries(opts.query ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${esc(k)}=${esc(v)}`).join("&");
  const headers: Record<string, string> = { host: host(), "x-amz-content-sha256": "UNSIGNED-PAYLOAD", "x-amz-date": t, ...(opts.headers ?? {}) };
  const signed = Object.keys(headers).filter((h) => h === "host" || h.startsWith("x-amz-")).sort();
  const canonical = [method, uri, query, signed.map((h) => `${h}:${headers[h].trim()}\n`).join(""), signed.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  const sig = hex(await hmac(await key(day), ["AWS4-HMAC-SHA256", t, scope, await sha(canonical)].join("\n")));
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${env("R2_ACCESS_KEY_ID")}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${sig}`;
  delete headers.host;
  return fetch(`https://${host()}${uri}${query ? "?" + query : ""}`, { method, headers, body: opts.body ?? null });
}

/** endereço temporário (envio ou leitura) para o navegador usar direto no R2 */
export async function r2Presign(method: "GET" | "PUT", objectKey: string, seconds = 3600, opts: { download?: string; contentType?: string; size?: number } = {}) {
  const t = stamp(), day = t.slice(0, 8), scope = `${day}/auto/s3/aws4_request`;
  const uri = `/${bucket()}/${escPath(objectKey)}`;
  // no envio, o tamanho vai assinado: o navegador não consegue mandar mais do que foi autorizado
  const headers = opts.size !== undefined ? ["content-length", "host"] : ["host"];
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": `${env("R2_ACCESS_KEY_ID")}/${scope}`, "X-Amz-Date": t,
    "X-Amz-Expires": String(Math.min(seconds, 604800)), "X-Amz-SignedHeaders": headers.join(";"),
    ...(opts.download ? { "response-content-disposition": `attachment; filename="${opts.download.replace(/["\\\r\n]/g, "_")}"` } : {}),
    ...(opts.contentType && method === "GET" ? { "response-content-type": opts.contentType } : {}),
  };
  const query = Object.entries(q).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${esc(k)}=${esc(v)}`).join("&");
  const canonHeaders = headers.map((h) => `${h}:${h === "host" ? host() : String(opts.size)}\n`).join("");
  const canonical = [method, uri, query, canonHeaders, headers.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const sig = hex(await hmac(await key(day), ["AWS4-HMAC-SHA256", t, scope, await sha(canonical)].join("\n")));
  return `https://${host()}${uri}?${query}&X-Amz-Signature=${sig}`;
}

export async function r2Put(objectKey: string, body: Blob | Uint8Array | ArrayBuffer, contentType = "application/octet-stream") {
  const res = await call("PUT", objectKey, { headers: { "content-type": contentType }, body: body as BodyInit });
  if (!res.ok) throw new Error(`R2 PUT ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
/** null se não existe */
export async function r2Get(objectKey: string): Promise<Response | null> {
  const res = await call("GET", objectKey);
  if (res.status === 404) { await res.body?.cancel(); return null; }
  if (!res.ok) throw new Error(`R2 GET ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}
export async function r2Head(objectKey: string): Promise<{ size: number; type: string; etag: string } | null> {
  const res = await call("HEAD", objectKey);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 HEAD ${res.status}`);
  return { size: Number(res.headers.get("content-length") ?? 0), type: res.headers.get("content-type") ?? "", etag: (res.headers.get("etag") ?? "").replace(/"/g, "") };
}
export async function r2Delete(keys: string[]) {
  for (let i = 0; i < keys.length; i += 10) {
    await Promise.all(keys.slice(i, i + 10).map(async (k) => { const res = await call("DELETE", k); await res.body?.cancel(); if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${res.status}`); }));
  }
}
export async function r2Copy(from: string, to: string) {
  const res = await call("PUT", to, { headers: { "x-amz-copy-source": `/${bucket()}/${escPath(from)}` } });
  if (!res.ok) throw new Error(`R2 COPY ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
/** uma pasta (sem descer nas subpastas): nomes dos arquivos e das subpastas */
export async function r2List(prefix: string, max = 1000): Promise<{ files: { name: string; size: number; modified: string }[]; folders: string[] }> {
  const p = prefix && !prefix.endsWith("/") ? prefix + "/" : prefix;
  const res = await call("GET", "", { query: { "list-type": "2", prefix: p, delimiter: "/", "max-keys": String(max) } });
  if (!res.ok) throw new Error(`R2 LIST ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const xml = await res.text();
  const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const files = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    name: un(/<Key>([\s\S]*?)<\/Key>/.exec(m[1])![1]).slice(p.length), size: Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? 0), modified: /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1])?.[1] ?? "",
  })).filter((f) => f.name);
  const folders = [...xml.matchAll(/<CommonPrefixes>\s*<Prefix>([\s\S]*?)<\/Prefix>/g)].map((m) => un(m[1]).slice(p.length).replace(/\/$/, ""));
  return { files, folders };
}
/** liga as permissões CORS do bucket (só funciona com chave de administrador) */
export async function r2PutCors(rules: unknown[]) {
  const xml = `<CORSConfiguration>${(rules as { origins: string[]; methods: string[]; headers: string[]; expose: string[]; maxAge: number }[]).map((r) => `<CORSRule>${r.origins.map((o) => `<AllowedOrigin>${o}</AllowedOrigin>`).join("")}${r.methods.map((m) => `<AllowedMethod>${m}</AllowedMethod>`).join("")}${r.headers.map((h) => `<AllowedHeader>${h}</AllowedHeader>`).join("")}${r.expose.map((h) => `<ExposeHeader>${h}</ExposeHeader>`).join("")}<MaxAgeSeconds>${r.maxAge}</MaxAgeSeconds></CORSRule>`).join("")}</CORSConfiguration>`;
  const res = await call("PUT", "", { query: { cors: "" }, body: xml, headers: { "content-type": "application/xml" } });
  return { status: res.status, body: (await res.text()).slice(0, 300) };
}

/** todos os arquivos embaixo de uma pasta, de qualquer profundidade (para apagar a conta de um cliente) */
export async function r2ListAll(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let token = "";
  for (let i = 0; i < 200; i++) {
    const res = await call("GET", "", { query: { "list-type": "2", prefix, "max-keys": "1000", ...(token ? { "continuation-token": token } : {}) } });
    if (!res.ok) throw new Error(`R2 LIST ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const xml = await res.text();
    const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    for (const m of xml.matchAll(/<Contents>[\s\S]*?<Key>([\s\S]*?)<\/Key>/g)) out.push(un(m[1]));
    token = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "";
    if (!token) break;
  }
  return out;
}

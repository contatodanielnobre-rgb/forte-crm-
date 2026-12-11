/* Arquivos das aprovações: gaveta privada "aprovacoes" do Supabase, usada só pelo servidor. */
import "server-only";

export const BUCKET = "aprovacoes";

function config() {
  const url = process.env.CREATOR_SUPABASE_URL, key = process.env.CREATOR_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Armazenamento de imagens não configurado (CREATOR_SUPABASE_*).");
  return { url: url.replace(/\/$/, ""), key };
}

async function api<T>(path: string, method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  const { url, key } = config();
  const r = await fetch(`${url}/storage/v1${path}`, {
    method, cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!r.ok) throw new Error(j.message || j.error || `armazenamento respondeu ${r.status}`);
  return j as T;
}
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/** copia um slide do Criador (gaveta "studio") para a gaveta das aprovações */
export async function copyFromStudio(source: string, dest: string) {
  await api("/object/copy", "POST", { bucketId: "studio", sourceKey: source, destinationBucket: BUCKET, destinationKey: dest });
}

/** devolve uma arte ajustada para a gaveta do Criador (vira a versão atual do slide) */
export async function copyToStudio(source: string, dest: string) {
  await api("/object/copy", "POST", { bucketId: BUCKET, sourceKey: source, destinationBucket: "studio", destinationKey: dest });
}

/** o próprio servidor grava um arquivo na gaveta (usado na importação do Paper) */
export async function putFile(path: string, data: Buffer, contentType: string) {
  const { url, key } = config();
  const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${enc(path)}`, {
    method: "POST", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": contentType, "x-upsert": "false" },
    body: new Uint8Array(data),
  });
  if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { message?: string }; throw new Error(j.message || `armazenamento respondeu ${r.status}`); }
}

/** endereço para o navegador enviar um arquivo direto ao armazenamento (sem passar pela Vercel) */
export async function signUpload(path: string) {
  const j = await api<{ url: string }>(`/object/upload/sign/${BUCKET}/${enc(path)}`, "POST", {});
  return `${config().url}/storage/v1${j.url}`;
}

/** endereços temporários para mostrar várias imagens; as que não existem ficam de fora */
export async function signedUrls(paths: string[], seconds: number, bucket: string = BUCKET) {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const list = await api<{ path: string; signedURL: string | null }[]>(`/object/sign/${bucket}`, "POST", { expiresIn: seconds, paths });
  for (const x of list) if (x.signedURL) out.set(x.path, `${config().url}/storage/v1${x.signedURL}`);
  return out;
}

export async function removeFiles(paths: string[]) {
  if (!paths.length) return;
  await api(`/object/${BUCKET}`, "DELETE", { prefixes: paths }).catch((e) => console.error("[aprovacoes] apagar arquivos", e));
}

/** a gaveta foi criada só para imagens; na primeira vez que alguém envia vídeo, ela passa a aceitar vídeo também */
let videoReady = false;
export async function allowVideos() {
  if (videoReady) return;
  await api(`/bucket/${BUCKET}`, "PUT", {
    public: false, file_size_limit: 104857600,
    allowed_mime_types: ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/quicktime", "video/webm"],
  }).catch((e) => console.error("[aprovacoes] liberar vídeos na gaveta", e instanceof Error ? e.message : e));
  videoReady = true;
}

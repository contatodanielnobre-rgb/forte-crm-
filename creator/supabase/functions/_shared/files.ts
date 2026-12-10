// Armazenamento das funções: imita `admin.storage.from(bucket)` do Supabase. Nos baldes que já foram para o R2
// (MOVED), grava só no R2 e lê do R2 com o Supabase como reserva (o que ainda não foi migrado continua abrindo).
// Os outros baldes e os métodos não listados seguem direto no Supabase. Sem as chaves do R2 tudo segue no Supabase.
// Cópia idêntica em kreator-ai/supabase/functions/_shared e forte-crm-admin/creator/supabase/functions/_shared.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { r2Copy, r2Delete, r2Get, r2Head, r2List, r2Presign, r2Put, r2Ready } from "./r2.ts";

export const MOVED = new Set(["studio"]);

type Body = Blob | Uint8Array | ArrayBuffer | string;
const bytes = (b: Body) => (typeof b === "string" ? new TextEncoder().encode(b) : b);
const fail = (message: string, status = "400") => ({ data: null, error: { message, statusCode: status, name: "StorageError" } });
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", mp4: "video/mp4", pdf: "application/pdf" };
const mimeOf = (path: string) => MIME[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

export function files(client: SupabaseClient, bucket: string) {
  const real = client.storage.from(bucket);
  if (!MOVED.has(bucket) || !r2Ready()) return real;
  const own = {
    async upload(path: string, body: Body, opts?: { contentType?: string; upsert?: boolean }) {
      try {
        if (!opts?.upsert && (await r2Head(path))) return fail("The resource already exists", "409");
        const blob = body as Blob;
        await r2Put(path, bytes(body) as Blob | Uint8Array, opts?.contentType ?? blob.type ?? mimeOf(path));
        return { data: { path, id: path, fullPath: `${bucket}/${path}` }, error: null };
      } catch (e) { return fail(e instanceof Error ? e.message : String(e), "500"); }
    },
    async download(path: string) {
      try {
        const res = await r2Get(path);
        if (res) return { data: await res.blob(), error: null };
      } catch (e) { console.error("files: R2 download", e instanceof Error ? e.message : e); }
      return real.download(path);
    },
    async createSignedUrl(path: string, seconds: number, opts?: { download?: string | boolean }) {
      try {
        if (await r2Head(path)) return { data: { signedUrl: await r2Presign("GET", path, seconds, { download: typeof opts?.download === "string" ? opts.download : undefined }) }, error: null };
      } catch (e) { console.error("files: R2 sign", e instanceof Error ? e.message : e); }
      return real.createSignedUrl(path, seconds, opts);
    },
    async createSignedUrls(paths: string[], seconds: number) {
      const out = await Promise.all(paths.map(async (path) => {
        const r = await own.createSignedUrl(path, seconds);
        return { path, signedUrl: r.data?.signedUrl ?? "", error: r.error ? r.error.message : null };
      }));
      return { data: out, error: null };
    },
    async remove(paths: string[]) {
      try { await r2Delete(paths); } catch (e) { console.error("files: R2 remove", e instanceof Error ? e.message : e); }
      return real.remove(paths);
    },
    async copy(from: string, to: string) {
      try {
        if (await r2Head(from)) await r2Copy(from, to);
        else {
          // ainda só no Supabase: vira cópia nova já no R2
          const { data, error } = await real.download(from);
          if (error || !data) return fail(error?.message ?? "Object not found", "404");
          await r2Put(to, data, data.type || mimeOf(to));
        }
        return { data: { path: to }, error: null };
      } catch (e) { return fail(e instanceof Error ? e.message : String(e), "500"); }
    },
    async list(prefix?: string, opts?: { limit?: number }) {
      const limit = opts?.limit ?? 100;
      const seen = new Map<string, Record<string, unknown>>();
      try {
        const { files: f, folders } = await r2List(prefix ?? "", Math.min(limit, 1000));
        for (const x of f) seen.set(x.name, { name: x.name, id: x.name, created_at: x.modified, updated_at: x.modified, metadata: { size: x.size, mimetype: mimeOf(x.name) } });
        for (const d of folders) seen.set(d, { name: d, id: null });
      } catch (e) { console.error("files: R2 list", e instanceof Error ? e.message : e); }
      const old = await real.list(prefix, opts as never);
      for (const x of old.data ?? []) if (!seen.has(x.name)) seen.set(x.name, x as unknown as Record<string, unknown>);
      return { data: [...seen.values()].slice(0, limit), error: null };
    },
  };
  return new Proxy(real, {
    get(target, prop, receiver) {
      if (prop in own) return (own as Record<string | symbol, unknown>)[prop];
      const v = Reflect.get(target, prop, receiver);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

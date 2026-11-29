"use client";
/* Envio das imagens do computador direto para o armazenamento (os arquivos não passam pela Vercel). */
import { requestUploads } from "./actions";

export const MAX_BYTES = 20 * 1024 * 1024;
const EXT: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const accepted = (f: File) => !!EXT[f.type] && f.size <= MAX_BYTES;

export async function sizeOf(file: Blob) {
  const bmp = await createImageBitmap(file);
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}

export interface Uploaded { path: string; width: number; height: number }

/** envia na ordem recebida, 4 por vez; avisa o andamento */
export async function uploadAll(files: File[], onProgress?: (done: number) => void): Promise<Uploaded[]> {
  const sizes = await Promise.all(files.map(sizeOf));
  const r = await requestUploads(files.map((f) => EXT[f.type]));
  if (!r.ok) throw new Error(r.error);
  let done = 0, next = 0;
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, async () => {
    while (next < files.length) {
      const i = next++;
      const put = await fetch(r.files[i].url, { method: "PUT", headers: { "Content-Type": files[i].type }, body: files[i] });
      if (!put.ok) throw new Error(`Não consegui enviar "${files[i].name}". Tente de novo.`);
      onProgress?.(++done);
    }
  }));
  return files.map((_, i) => ({ path: r.files[i].path, ...sizes[i] }));
}

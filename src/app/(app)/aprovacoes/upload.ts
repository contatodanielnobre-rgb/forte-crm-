"use client";
/* Envio das artes e vídeos do computador direto para o armazenamento (os arquivos não passam pela Vercel). */
import { requestUploads } from "./api";

export const MAX_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const EXT: Record<string, "png" | "jpg" | "webp" | "mp4" | "mov" | "webm"> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
};
export const ACCEPT = Object.keys(EXT).join(",");
export const isVideo = (f: File) => f.type.startsWith("video/");
export const accepted = (f: File) => !!EXT[f.type] && f.size <= (isVideo(f) ? MAX_VIDEO_BYTES : MAX_BYTES);
export const ACCEPT_HINT = "Use imagens PNG, JPG ou WEBP de até 20 MB, ou vídeos MP4, MOV ou WEBM de até 100 MB.";

function videoSize(file: Blob) {
  return new Promise<{ width: number; height: number }>((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (w: number, h: number) => { URL.revokeObjectURL(url); resolve({ width: w || 1080, height: h || 1920 }); };
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
    // formato que o navegador não abre (alguns .mov): segue com o tamanho de um Reels
    v.onerror = () => done(1080, 1920);
    v.src = url;
  });
}

export async function sizeOf(file: File) {
  if (isVideo(file)) return videoSize(file);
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
      if (!put.ok) {
        const big = put.status === 413 || (await put.text().catch(() => "")).toLowerCase().includes("size");
        throw new Error(big ? `"${files[i].name}" passou do limite do armazenamento. Comprima o arquivo e tente de novo.` : `Não consegui enviar "${files[i].name}". Tente de novo.`);
      }
      onProgress?.(++done);
    }
  }));
  return files.map((_, i) => ({ path: r.files[i].path, ...sizes[i] }));
}

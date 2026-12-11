// Nano Banana 3 (gemini-nano-banana-3) pela Interactions API do Google. Recebe o MESMO prompt, as mesmas imagens de referência
// e a mesma máscara que iriam para o GPT Image: só o motor muda. Em teste, liberado para contas escolhidas (studio_beta_users).

import { Buffer } from "node:buffer";

export const BANANA = "gemini-nano-banana-3";
export interface BananaRef { name: string; mime: string; bytes: Uint8Array; url?: string }
export interface BananaInput {
  key: string; prompt: string; aspect: string; quality: string; refs: BananaRef[]
  edit?: { image: BananaRef; mask?: BananaRef; annotated?: BananaRef }
  /** máscara sobre a primeira imagem de `refs` (padrão da OpenAI: transparente = pode mudar) */
  mask?: BananaRef
  small?: boolean
  signal?: AbortSignal
}
export interface BananaUsage { input_tokens: number; output_tokens: number; thought_tokens: number; model: string; size: string; cost_usd: number }

const RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "1:4", "4:1", "1:8", "8:1"];
const value = (a: string) => { const [w, h] = a.split(/[:x/]/).map(Number); return w > 0 && h > 0 ? w / h : 0.8; };
export const bananaRatio = (aspect: string) => RATIOS.map((r) => ({ r, d: Math.abs(Math.log(value(r) / value(aspect))) })).sort((a, b) => a.d - b.d)[0].r;

/** O quadrado sai com 1024 px no 1K (o mesmo de hoje). Nos outros formatos o 1K fica abaixo de 1080p, então vai 2K. */
export function bananaSize(aspect: string, quality: string, small?: boolean): "1K" | "2K" | "4K" {
  if (quality === "4k") return "4K";
  if (small || quality === "low") return "1K";
  const v = value(aspect);
  return Math.abs(v - 1) < 0.01 ? "1K" : "2K";
}

// base64 pelo caminho nativo: em JavaScript, imagens de vários MB gastam boa parte do limite de CPU do servidor
const toB64 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64");
const fromB64 = (s: string) => { const b = Buffer.from(s, "base64"); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); };
// arte grande vai por endereço assinado (o Google busca direto no armazenamento): subir vários MB daqui travava o pedido
const image = (r: BananaRef, kind?: "base_image" | "mask") => ({ type: "image", mime_type: r.mime === "image/jpg" ? "image/jpeg" : r.mime, ...(r.url && r.bytes.length > 900_000 ? { uri: r.url } : { data: toB64(r.bytes) }), ...(kind ? { annotations: [{ type: "image_metadata", reference_type: kind }] } : {}) });

// ---------- máscara ----------
// A OpenAI marca com transparência o que pode mudar; o Google quer branco no que muda e preto no resto, no tamanho exato da imagem.
// Feito na mão (zlib nativo, só o canal alfa): decodificar e recodificar imagens 2K com biblioteca estoura o limite de CPU do servidor.
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset + at, 4).getUint32(0);
const isPng = (b: Uint8Array) => b.length > 33 && b[0] === 0x89 && b[1] === 0x50;
const pipe = async (data: Uint8Array, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer());

/** Canal alfa de um PNG RGBA de 8 bits (é o que o canvas do navegador grava quando há transparência). */
export async function pngAlpha(b: Uint8Array): Promise<{ w: number; h: number; a: Uint8Array }> {
  if (!isPng(b) || b[24] !== 8 || b[25] !== 6 || b[28] !== 0) throw new Error("Máscara em formato inesperado. Marque a área de novo.");
  const w = u32(b, 16), h = u32(b, 20);
  const idat: Uint8Array[] = [];
  for (let at = 8; at + 8 <= b.length; at += 12 + u32(b, at)) if (b[at + 4] === 73 && b[at + 5] === 68 && b[at + 6] === 65 && b[at + 7] === 84) idat.push(b.subarray(at + 8, at + 8 + u32(b, at)));
  const raw = await pipe(new Uint8Array(await new Blob(idat).arrayBuffer()), new DecompressionStream("deflate"));
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1), filter = raw[row];
    for (let x = 0; x < w; x++) {
      const left = x ? a[y * w + x - 1] : 0, up = y ? a[(y - 1) * w + x] : 0, corner = x && y ? a[(y - 1) * w + x - 1] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) { const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner); add = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner; }
      a[y * w + x] = (raw[row + 1 + x * 4 + 3] + add) & 255;
    }
  }
  return { w, h, a };
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}

/** PNG em tons de cinza: branco onde a máscara da OpenAI é transparente, preto no resto, no tamanho de `base`. */
export async function binaryMask(mask: Uint8Array, base: Uint8Array): Promise<Uint8Array> {
  const m = await pngAlpha(mask);
  const w = isPng(base) ? u32(base, 16) : m.w, h = isPng(base) ? u32(base, 20) : m.h;
  const rows = new Uint8Array((w + 1) * h);
  for (let y = 0; y < h; y++) {
    const from = Math.floor((y * m.h) / h) * m.w;
    const at = y * (w + 1) + 1;
    if (m.w === w) for (let x = 0; x < w; x++) rows[at + x] = m.a[from + x] < 128 ? 255 : 0;
    else for (let x = 0; x < w; x++) rows[at + x] = m.a[from + Math.floor((x * m.w) / w)] < 128 ? 255 : 0;
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h); head[8] = 8;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", await pipe(rows, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function bananaImage(i: BananaInput): Promise<{ bytes: Uint8Array; usage: BananaUsage }> {
  const mask = i.edit ? i.edit.mask : i.mask;
  const inputs = i.edit ? [i.edit.image, ...(i.edit.annotated ? [i.edit.annotated] : [])] : i.refs;
  const size = bananaSize(i.aspect, i.quality, i.small);
  const t0 = Date.now(), step = (what: string) => console.log("banana", what, `${Date.now() - t0}ms`);
  step(`entrada ${inputs.length} imagens ${inputs.map((r) => Math.round(r.bytes.length / 1024)).join("+")}KB${mask ? " com máscara" : ""}`);
  // até 14 imagens por pedido (a máscara conta como uma)
  const list = inputs.slice(0, mask ? 13 : 14);
  const parts: Record<string, unknown>[] = list.map((r, n) => image(r, mask && n === 0 ? "base_image" : undefined));
  // a máscara vai por último: a numeração das imagens que o prompt cita continua a mesma do GPT
  if (mask && list[0]) parts.push(image({ name: "mask.png", mime: "image/png", bytes: await binaryMask(mask.bytes, list[0].bytes) }, "mask"));
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST", signal: i.signal,
    headers: { "x-goog-api-key": i.key, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model: BANANA, store: false,
      input: [{ type: "text", text: i.prompt }, ...parts],
      response_format: { type: "image", mime_type: "image/png", background: "opaque", image_size: size, ...(mask ? {} : { aspect_ratio: bananaRatio(i.aspect) }) },
    }),
  });
  const data = await res.json().catch(() => ({}));
  step(`resposta ${res.status}`);
  // só a conta liberada para o teste chega aqui: vê o motivo de verdade, em vez de "serviço ocupado"
  if (res.status === 429 && /spending cap|billing|prepay|credit/i.test(String(data?.error?.message ?? ""))) throw new Error("Nano Banana: o limite de gasto da sua chave do Google acabou. Aumente em ai.studio/spend ou volte o seletor para o GPT.");
  if (!res.ok) throw new Error(`Google Gemini (${BANANA}): ${res.status} ${String(data?.error?.message ?? "").slice(0, 400)}`);
  type Part = { type?: string; data?: string; text?: string };
  const out: Part[] = (data.steps ?? []).filter((s: { type?: string }) => s.type === "model_output").flatMap((s: { content?: Part[] }) => s.content ?? []);
  const img = out.filter((c) => c.type === "image" && c.data).pop();
  if (!img) {
    const why = out.map((c) => c.text ?? "").join(" ").trim() || String(data.error?.message ?? data.status ?? "");
    const blocked = /safety|policy|prohibit|block/i.test(why);
    throw new Error(`Nano Banana não gerou a imagem${blocked ? " (safety system)" : ""}: ${why.slice(0, 300)}`);
  }
  const u = data.usage ?? {};
  const imageOut = (u.output_tokens_by_modality ?? []).find((m: { modality?: string }) => m.modality === "image")?.tokens ?? { "1K": 1120, "2K": 1680, "4K": 3780 }[size];
  const input = Number(u.total_input_tokens ?? 0), thought = Number(u.total_thought_tokens ?? 0), textOut = Math.max(0, Number(u.total_output_tokens ?? imageOut) - imageOut);
  // preço oficial por 1M: entrada US$ 1,50 · texto e raciocínio US$ 7,50 · imagem US$ 30
  const cost = Math.round(((input * 1.5 + imageOut * 30 + (thought + textOut) * 7.5) / 1e6) * 10000) / 10000;
  return { bytes: fromB64(img.data!), usage: { input_tokens: input, output_tokens: imageOut + textOut, thought_tokens: thought, model: BANANA, size, cost_usd: cost } };
}

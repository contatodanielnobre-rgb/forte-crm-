// Monta (ou busca) o estúdio de um carrossel do Criador. Usado na geração das imagens e nos ajustes do cliente.
import { AGENCY_SKILL, FOREIGN_IDENTITY, craftOnly, isAgency } from "./agency-split.ts";
import { IDENTITY_PER_SLIDE, isPattern } from "./elements.ts";
import { artCandidates, artSystem, artUser, chatJson, sanitizeArt, type Art } from "./art.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
export interface ArtImage { mime: string; bytes: Uint8Array }

const toB64 = (u8: Uint8Array) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
export const visionPart = (r: ArtImage, detail: "low" | "high" = "low") => ({ type: "image_url", image_url: { url: `data:${r.mime};base64,${toB64(r.bytes)}`, detail } });

export async function carouselStudio(o: {
  admin: Db
  gen: Record<string, unknown>
  brand: Record<string, unknown>
  base: { id: string; skill_doc: string | null } | null
  /** baixa um arquivo da gaveta "studio" respeitando as permissões de quem pediu */
  download: (path: string) => Promise<ArtImage>
  key: () => Promise<{ key: string; model: string }>
  timeoutMs?: number
  /** fontes aprendidas na skill de tipografia */
  type?: string
  /** ramo do pedido: as referências dele vêm primeiro */
  niche?: string
}): Promise<Art | null> {
  const { admin, gen, brand, base } = o;
  const saved = await admin.from("studio_art").select("data").eq("generation_id", String(gen.id)).maybeSingle();
  if (saved.error) return null;
  if (saved.data?.data) return saved.data.data as Art;
  const { data: slides } = await admin.from("studio_images").select("slide_index, role, slide_text, slide_notes").eq("generation_id", String(gen.id)).eq("is_current", true).order("slide_index");
  const refsOf = async (id: string) => ((await admin.from("studio_assets").select("id, storage_path, thumb_path, favorite, tags, meta").eq("brand_id", id).eq("kind", "reference").order("created_at", { ascending: false }).limit(200)).data ?? []) as { id: string; storage_path: string; thumb_path: string | null; favorite: boolean; tags: string[] }[];
  // identidade visual que o cliente enviou (marcada como padrão): vai separada, nunca misturada às referências do treino
  const own = await refsOf(String(brand.id));
  const idPool = ((gen.meta ?? {}) as Record<string, unknown>).pattern === true ? own.filter((a) => isPattern({ kind: "reference", meta: a.meta })).slice(0, IDENTITY_PER_SLIDE) : [];
  let pool = own.filter((a) => !isPattern({ kind: "reference", meta: a.meta }));
  // marca com poucas referências próprias aprende também com o treino base da agência
  if (pool.length < 8 && base && base.id !== brand.id) pool = [...pool, ...await refsOf(base.id)];
  const niche = o.niche;
  if (niche) pool = [...pool].sort((a, b) => Number((b as { meta?: { niche?: string } }).meta?.niche === niche) - Number((a as { meta?: { niche?: string } }).meta?.niche === niche));
  const style = ((gen.meta ?? {}) as Record<string, unknown>).style as string | undefined;
  const seen: { id: string; ref: ArtImage }[] = [];
  await Promise.all(artCandidates(pool, style ?? null, 12).map(async (c) => { try { seen.push({ id: c.id, ref: await o.download(c.thumb_path ?? c.storage_path) }); } catch (_) { /* referência que sumiu fica de fora */ } }));
  const identity: ArtImage[] = [];
  await Promise.all(idPool.map(async (c, i) => { try { identity[i] = await o.download(c.storage_path); } catch (_) { /* arte que sumiu fica de fora */ } }));
  const idSeen = identity.filter(Boolean);
  const { key, model } = await o.key();
  const { data } = await chatJson({
    key, model, timeoutMs: o.timeoutMs ?? 40_000,
    system: artSystem({ brandName: String(brand.name ?? ""), base: brand.is_base ? String(brand.skill_doc ?? "") : craftOnly(base?.skill_doc), brand: brand.is_base ? null : String(brand.skill_doc ?? ""), refs: seen.length, identity: idSeen.length }) +
      (!brand.is_base && base && base.id !== brand.id ? `\n\n${FOREIGN_IDENTITY}` : "") + (isAgency(brand) ? `\n\n${AGENCY_SKILL}` : "") + (o.type ? `${o.type}\nEm "fonts" use nomes dessas fontes quando a marca não tiver as dela.` : ""),
    parts: [
      { type: "text", text: artUser({ request: (((gen.meta as Record<string, unknown> | null)?.wish) ? `O USUÁRIO DESCREVEU O QUE QUER (instrução explícita: vale mais que o automático, combine com o sistema visual e decida o que ele não disse): ${String((gen.meta as Record<string, unknown>).wish).slice(0, 2500)}${(gen.meta as Record<string, unknown>).avoid ? ` | EVITAR: ${String((gen.meta as Record<string, unknown>).avoid).slice(0, 300)}` : ""}\n\n` : "") + String(gen.input_text ?? ""), slides: ((slides ?? []) as Record<string, unknown>[]).map((s) => ({ idx: Number(s.slide_index), role: s.role as string, text: s.slide_text as string, notes: s.slide_notes as string })) }) },
      ...seen.flatMap((x, i) => [{ type: "text", text: `Referência ${i + 1}:` }, visionPart(x.ref)]),
      ...idSeen.flatMap((x, i) => [{ type: "text", text: `Identidade ${i + 1} (arte do cliente):` }, visionPart(x, "high")]),
    ],
  });
  const art = sanitizeArt(data, seen.map((x) => x.id));
  if (!art) return null;
  await admin.from("studio_art").upsert({ generation_id: String(gen.id), data: art }, { onConflict: "generation_id", ignoreDuplicates: true });
  return art;
}

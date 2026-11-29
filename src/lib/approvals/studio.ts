/* Os carrosséis e criativos prontos do Criador de Conteúdo da agência, para escolher o que vai para aprovação.
   Só as marcas da casa (owner_id vazio): criações de clientes do Kriar AI nunca aparecem aqui. */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { signedUrls } from "./storage";

export interface StudioSlide { imageId: string; index: number; url: string; width: number | null; height: number | null }
export interface StudioCarousel { id: string; title: string; brand: string; caption: string; createdAt: string; slides: StudioSlide[] }

interface Row { gen: string; input_text: string | null; caption: string | null; hashtags: string[] | null; created_at: string | Date; brand: string; image: string; slide_index: number; storage_path: string; width: number | null; height: number | null }

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** a primeira linha do pedido vira o nome do carrossel, sem o "Slide 1:" do começo */
const shortTitle = (t: string | null) => { const line = ((t ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "").replace(/^(slide|card|l[âa]mina|capa)\s*\d*\s*[:\-–.)]\s*/i, ""); return line.length > 70 ? `${line.slice(0, 69).trimEnd()}…` : line; };

/** os mais recentes; com `include`, garante que aquele (vindo do botão no Criador) esteja na lista */
export async function studioCarousels(include?: string, limit = 40): Promise<StudioCarousel[]> {
  try {
    const extra = include && UUID_RE.test(include) ? sql`or g.id = ${include}::uuid` : sql``;
    const rows = (await db.execute(sql`
      with recent as (
        select g.id from studio_generations g
        join studio_brands b on b.id = g.brand_id and b.owner_id is null
        where g.kind in ('carousel', 'static') and exists (select 1 from studio_images i where i.generation_id = g.id and i.is_current and i.storage_path is not null)
        order by g.created_at desc limit ${limit}
      )
      select g.id::text as gen, g.input_text, g.caption, g.hashtags, g.created_at, b.name as brand, i.id::text as image, i.slide_index, i.storage_path, i.width, i.height
      from studio_generations g
      join studio_brands b on b.id = g.brand_id and b.owner_id is null
      join studio_images i on i.generation_id = g.id and i.is_current and i.storage_path is not null
      where g.id in (select id from recent) ${extra}
      order by g.created_at desc, g.id, i.slide_index`)) as unknown as Row[];
    const urls = await signedUrls(rows.map((r) => r.storage_path), 3600, "studio");
    const map = new Map<string, StudioCarousel>();
    for (const r of rows) {
      const url = urls.get(r.storage_path);
      if (!url) continue;
      const c = map.get(r.gen) ?? {
        id: r.gen, brand: r.brand, createdAt: new Date(r.created_at).toISOString(), title: shortTitle(r.input_text) || `Carrossel ${r.brand}`,
        caption: [r.caption?.trim(), (r.hashtags ?? []).map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")].filter(Boolean).join("\n\n"), slides: [],
      };
      c.slides.push({ imageId: r.image, index: r.slide_index, url, width: r.width, height: r.height });
      map.set(r.gen, c);
    }
    return [...map.values()];
  } catch (e) {
    console.error("[aprovacoes] carrosséis do Criador", e instanceof Error ? e.message : e);
    return [];
  }
}

/** arquivos das imagens escolhidas (apenas das marcas da casa) */
export async function studioFiles(ids: string[]) {
  const valid = ids.filter((i) => UUID_RE.test(i));
  if (!valid.length) return new Map<string, { path: string; width: number | null; height: number | null }>();
  const rows = (await db.execute(sql`
    select i.id::text as id, i.storage_path, i.width, i.height from studio_images i
    join studio_brands b on b.id = i.brand_id and b.owner_id is null
    where i.storage_path is not null and i.id in (${sql.join(valid.map((v) => sql`${v}::uuid`), sql`, `)})`)) as unknown as { id: string; storage_path: string; width: number | null; height: number | null }[];
  return new Map(rows.map((r) => [r.id, { path: r.storage_path, width: r.width, height: r.height }]));
}

/** quando o slide enviado veio do Criador e lá já existe uma versão mais nova, devolve o id dela */
export async function newerVersions(sourceIds: string[]) {
  const valid = sourceIds.filter((i) => UUID_RE.test(i));
  if (!valid.length) return new Map<string, string>();
  try {
    const rows = (await db.execute(sql`
      select old.id::text as old, cur.id::text as cur from studio_images old
      join studio_images cur on cur.generation_id = old.generation_id and cur.slide_index = old.slide_index and cur.is_current and cur.storage_path is not null and cur.id <> old.id
      where old.id in (${sql.join(valid.map((v) => sql`${v}::uuid`), sql`, `)})`)) as unknown as { old: string; cur: string }[];
    return new Map(rows.map((r) => [r.old, r.cur]));
  } catch { return new Map<string, string>(); }
}

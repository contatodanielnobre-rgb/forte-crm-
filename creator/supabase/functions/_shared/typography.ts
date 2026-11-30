// A skill de TIPOGRAFIA: lê as letras de cada imagem do treino (fonte pelo nome, peso, caixa, cantos, tamanho…),
// resume por categoria/ramo e entrega aos criadores quais fontes cada tipo de peça costuma usar.
import { AD_CODES } from "./ad-codes.ts";
import { FONT_LIBRARY } from "./fonts.ts";

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

export const TYPE_KINDS: Record<string, string> = { reference: "carrosséis e estáticos", logo_ref: "logos", thumb_ref: "thumbnails", ad_ref: "anúncios", brand_ref: "branding", site_ref: "sites" };
const NICHES = AD_CODES.filter((c) => c.group === "nicho");
const NICHE_IDS = new Set(NICHES.map((c) => c.id));
export const nicheName = (id: string) => (id === "_geral" ? "Geral" : NICHES.find((c) => c.id === id)?.name ?? id);

const EXTRA = ["Funnel Display", "Funnel Sans", "Inter", "Poppins", "Montserrat", "Open Sans", "Roboto", "Manrope", "Plus Jakarta Sans", "Sora", "Outfit", "Space Grotesk", "DM Sans", "Urbanist", "Figtree", "Onest", "Geist", "Bricolage Grotesque", "Instrument Sans", "Instrument Serif", "Playfair Display", "Cormorant Garamond", "DM Serif Display", "Libre Baskerville", "Nunito", "Raleway", "Lato", "Archivo", "Archivo Black", "Anton", "Bebas Neue", "Oswald", "League Spartan"];
const CATALOG = [...new Set([...EXTRA, ...FONT_LIBRARY.map((f) => f.family)])];

export interface TypeFace { family: string; alts: string[]; cls: string; weight: number; case: string; width: string; tracking: string; corners: string; contrast: string }
export interface TypeRead { has_text: boolean; sample: string; niche: string; main: TypeFace | null; second: TypeFace | null; size_pct: number; ratio: string; notes: string; verified?: { family: string; weight: number; confidence: number } }

export const TYPE_SKILL = `Você é um tipógrafo sênior. Sua única tarefa é ler as LETRAS de cada imagem (título de anúncio, capa, logo, fachada, uniforme, página de site) e identificar a fonte pelo desenho.
Olhe: o "a" e o "g" (um ou dois andares), o "R", o "t", o "G", os números, terminais (retos, redondos, cortados), cantos (vivos ou arredondados), eixo e contraste entre traços, largura, altura-x, espaçamento, serifas, personalizações.
Em "family" escreva o NOME de uma fonte real: a própria, se reconhecer, ou a mais parecida do Google Fonts. Fontes fechadas (San Francisco, Helvetica, Neue Haas, Gotham, Circular, Futura) vão em "notes" e em "family" entra a equivalente do Google Fonts (ex.: San Francisco → Inter).
Não chute sempre Inter, Poppins ou Montserrat: escolha pelo desenho. Letras desenhadas à mão (logo exclusiva): a família mais próxima e diga nas notas o que foi personalizado.
Candidatas comuns (não se limite a elas): ${CATALOG.slice(0, 140).join(", ")}.
Responda SOMENTE em JSON válido.`;

const FACE = `{ "family": "nome da fonte", "alts": ["2 parecidas"], "class": "sans | serif | slab | condensed | display | script | rounded | mono | tech", "weight": 100 a 900, "case": "upper | lower | mixed", "width": "condensed | normal | wide", "tracking": "apertado | normal | aberto", "corners": "vivos | levemente arredondados | arredondados", "contrast": "baixo | médio | alto" }`;
export function typeReadPrompt(n: number, kind: string) {
  return `São ${n} imagens do treino de ${TYPE_KINDS[kind] ?? "design"}, na ordem. Devolva { "items": [ ${n} objetos ] }, cada um:
{ "has_text": true, "sample": "a palavra ou as 2 palavras maiores, exatamente como escritas", "niche": "o ramo da empresa, um destes ids: ${NICHES.map((c) => c.id).join(", ")} (ou vazio)", "main": ${FACE} (a fonte das letras principais), "second": a fonte do texto de apoio no mesmo formato, ou null, "size_pct": altura da maior letra maiúscula em % da altura da imagem, "ratio": "proporção entre título e apoio, ex.: 3:1", "notes": "1 ou 2 frases com as nuances: curvas, cantos, cortes, ligaduras, efeitos, personalizações" }
Imagem sem texto: has_text false e main null.`;
}

const face = (v: unknown): TypeFace | null => {
  const f = obj(v), family = clip(f.family, 50).replace(/\s*\(.*$/, "");
  if (!family || !/^[A-Za-z0-9][A-Za-z0-9 ]{1,40}$/.test(family)) return null;
  const known = CATALOG.find((x) => x.toLowerCase() === family.toLowerCase());
  const w = Math.round(Number(f.weight) / 100) * 100;
  return { family: known ?? family, alts: (Array.isArray(f.alts) ? f.alts : []).map((x) => clip(x, 40)).filter(Boolean).slice(0, 3), cls: clip(f.class, 20), weight: w >= 100 && w <= 900 ? w : 400, case: clip(f.case, 10), width: clip(f.width, 12), tracking: clip(f.tracking, 12), corners: clip(f.corners, 30), contrast: clip(f.contrast, 10) };
};
export function sanitizeTypeReads(raw: unknown, n: number): TypeRead[] {
  const list = obj(raw).items;
  return (Array.isArray(list) ? list : []).slice(0, n).map((x) => {
    const r = obj(x), main = face(r.main);
    return { has_text: !!main && r.has_text !== false, sample: clip(r.sample, 60), niche: NICHE_IDS.has(String(r.niche)) ? String(r.niche) : "", main, second: face(r.second), size_pct: Math.max(0, Math.min(100, Number(r.size_pct) || 0)), ratio: clip(r.ratio, 12), notes: clip(r.notes, 260) };
  });
}

export interface TypeUse { family: string; weight: number; pct: number; n: number }
export interface TypeCategory { n: number; title: TypeUse[]; body: TypeUse[]; traits: string[]; size_pct: number; notes: string[] }
export type TypeProfile = Record<string, TypeCategory>;

const top = (list: { family: string; weight: number }[], k: number): TypeUse[] => {
  const m = new Map<string, number[]>();
  for (const f of list) m.set(f.family, [...(m.get(f.family) ?? []), f.weight]);
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, k).map(([family, w]) => ({ family, weight: w.sort((a, b) => a - b)[Math.floor(w.length / 2)], pct: Math.round((w.length / list.length) * 100), n: w.length }));
};
const common = (list: string[]) => { const m = new Map<string, number>(); list.filter(Boolean).forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""; };

/** resumo por categoria (ou ramo) das leituras de uma pasta */
export function computeTypeProfile(items: { read: TypeRead; categories: string[] }[]): TypeProfile {
  const groups = new Map<string, TypeRead[]>();
  for (const it of items) {
    if (!it.read?.has_text || !it.read.main) continue;
    for (const c of new Set(["_geral", ...it.categories, it.read.niche].filter(Boolean))) groups.set(c, [...(groups.get(c) ?? []), it.read]);
  }
  const out: TypeProfile = {};
  for (const [id, reads] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 60)) {
    // a leitura conferida com a folha de fontes vale mais que o palpite
    const mains = reads.map((r) => (r.verified && r.verified.confidence >= 0.55 ? { family: r.verified.family, weight: r.verified.weight } : r.main!));
    const traits = [common(reads.map((r) => r.main!.cls)), common(reads.map((r) => r.main!.case)) === "upper" ? "caixa alta" : "", common(reads.map((r) => r.main!.corners)) && `cantos ${common(reads.map((r) => r.main!.corners))}`, common(reads.map((r) => r.main!.tracking)) && `espaçamento ${common(reads.map((r) => r.main!.tracking))}`, common(reads.map((r) => r.ratio)) && `título/apoio ${common(reads.map((r) => r.ratio))}`].filter(Boolean) as string[];
    const sizes = reads.map((r) => r.size_pct).filter((x) => x > 0);
    out[id] = { n: reads.length, title: top(mains, 5), body: top(reads.filter((r) => r.second).map((r) => r.second!), 4), traits, size_pct: sizes.length ? Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) : 0, notes: reads.map((r) => r.notes).filter(Boolean).slice(0, 4) };
  }
  return out;
}

const faces = (l: TypeUse[]) => l.map((f) => `${f.family} ${f.weight} (${f.pct}%)`).join(", ");
const describe = (label: string, c: TypeCategory) => `- ${label} (${c.n} peças): títulos ${faces(c.title) || "sem padrão"}${c.body.length ? `; apoio ${faces(c.body)}` : ""}${c.traits.length ? `; traços: ${c.traits.join(", ")}` : ""}${c.size_pct ? `; letra grande ≈ ${c.size_pct}% da altura` : ""}`;

/** o texto que acompanha o planejamento: as fontes de cada categoria que importam para este pedido */
export function typeBlock(brain: TypeProfile | null | undefined, mine: TypeProfile | null | undefined, categories: string[] = [], label: (id: string) => string = nicheName): string {
  const part = (p: TypeProfile | null | undefined, title: string) => {
    if (!p || !Object.keys(p).length) return "";
    const wanted = categories.filter((c) => p[c]);
    const rest = Object.keys(p).filter((c) => c !== "_geral" && !wanted.includes(c)).slice(0, wanted.length ? 4 : 12);
    const ids = [...wanted, ...(p._geral ? ["_geral"] : []), ...rest];
    const notes = wanted.flatMap((c) => p[c].notes).slice(0, 4);
    return `## ${title}\n${ids.map((c) => describe(label(c), p[c])).join("\n")}${notes.length ? `\nNuances: ${notes.join(" ")}` : ""}`;
  };
  const body = [part(brain, "Padrão aprendido"), part(mine, "Desta empresa (tem prioridade)")].filter(Boolean).join("\n");
  return body ? `# TIPOGRAFIA APRENDIDA NO TREINO (fontes reais usadas em cada categoria)\nQuando o cliente não pedir fonte, escolha a da categoria/ramo deste pedido e escreva o NOME exato dela. Varie entre as mais usadas nas versões diferentes.\n${body}`.slice(0, 5000) : "";
}

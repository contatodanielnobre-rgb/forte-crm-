// Categorias do treino: cada referência é lida uma a uma, classificada pelo ramo e, na hora de criar, entram as
// referências e as notas da categoria do pedido. Vale para logos, carrosséis, estáticos e branding.
import { AD_CODES } from "./ad-codes.ts";

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
const arr = (v: unknown, n: number, len: number): string[] => (Array.isArray(v) ? v : []).map((x) => clip(x, len)).filter(Boolean).slice(0, n);

const NICHES = AD_CODES.filter((c) => c.group === "nicho");
const IDS = new Set(NICHES.map((c) => c.id));
export const NICHE_LIST = NICHES.map((c) => c.id).join(", ");
export const categoryName = (id: string) => (id === "_geral" ? "Geral" : NICHES.find((c) => c.id === id)?.name ?? id);
export const nicheId = (v: unknown) => (IDS.has(String(v)) ? String(v) : "");

export const LOGO_KINDS: Record<string, string> = { symbol: "só símbolo", wordmark: "logotipo (só nome)", combination: "símbolo + nome", emblem: "emblema/selo", monogram: "monograma", lettermark: "iniciais", mascot: "mascote", abstract: "abstrato" };

export interface RefObs { summary: string; niche: string; uses: string[]; kind: string; style: string; symbol: string; typography: string; colors: string; layout: string; craft: string; quality: number }

export const OBSERVE_SYSTEM = "Você é diretor de criação sênior. Analisa uma referência por vez, com precisão técnica: o que é, para que ramo e ocasião serve, como foi construída e o que lhe dá cara de design profissional (sem cara de IA). Não invente o que não dá para ver. Responda SEMPRE em JSON válido, em português do Brasil.";
export function observePrompt(n: number, what: "logo" | "peça") {
  return `Analise as ${n} imagens anexas, na ordem (${what === "logo" ? "logos" : "capas, slides e posts"}). Devolva JSON { "items": [ ${n} objetos ] }, cada um:
{ "summary": "o que é (1 frase)", "niche": "o ramo a que esta referência serve melhor, um destes ids: ${NICHE_LIST} (ou vazio)", "uses": ["2 a 4 usos: ramos, ocasiões ou tipos de negócio em que este estilo funciona, ex.: barbearia, lançamento"], "kind": "${what === "logo" ? Object.keys(LOGO_KINDS).join(" | ") : "capa | slide | cta | estatico"}", "style": "estilo em poucas palavras", "symbol": "${what === "logo" ? "a ideia do símbolo e como foi construído (formas, grade, espaço negativo, traço)" : "o elemento principal e o tratamento da foto"}", "typography": "a fonte pelo nome (a mais parecida) e como está tratada", "colors": "paleta e uso", "layout": "composição, hierarquia e proporções", "craft": "detalhes de acabamento que mostram qualidade", "quality": 1 a 10 }`;
}
export function sanitizeRefObs(raw: unknown, n: number): RefObs[] {
  const list = obj(raw).items;
  return (Array.isArray(list) ? list : []).slice(0, n).map((x) => {
    const r = obj(x);
    return { summary: clip(r.summary, 240), niche: nicheId(r.niche), uses: arr(r.uses, 4, 40), kind: clip(r.kind, 20), style: clip(r.style, 80), symbol: clip(r.symbol, 320), typography: clip(r.typography, 220), colors: clip(r.colors, 160), layout: clip(r.layout, 240), craft: clip(r.craft, 240), quality: Math.max(1, Math.min(10, Math.round(Number(r.quality)) || 5)) };
  });
}

type Seen = Partial<RefObs> | null | undefined;
const top = (list: string[], k: number) => { const m = new Map<string, number>(); list.filter(Boolean).forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([x]) => x); };
/** a referência serve para o ramo do pedido? */
export const fits = (o: Seen, niche: string, words = "") => !!o && ((!!niche && o.niche === niche) || (!!words && (o.uses ?? []).some((u) => u.length > 3 && words.toLowerCase().includes(u.toLowerCase()))));

/** as notas da categoria do pedido, tiradas das próprias leituras */
export function categoryBlock(list: Seen[], niche: string, words = ""): string {
  const all = list.filter(Boolean) as RefObs[];
  if (!all.length) return "";
  const mine = all.filter((o) => fits(o, niche, words)).sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0));
  const cats = top(all.map((o) => o.niche), 30);
  const head = `# CATEGORIAS DO TREINO\nO treino tem referências de: ${cats.map((c) => `${categoryName(c)} (${all.filter((o) => o.niche === c).length})`).join(", ") || "vários ramos"}.`;
  if (!mine.length) return `${head}\nNenhuma referência deste ramo ainda: use o padrão geral e o que o ramo pede.`;
  const lines = mine.slice(0, 8).map((o, i) => `${i + 1}. ${o.summary} | ${[o.kind && (LOGO_KINDS[o.kind] ?? o.kind), o.style, o.symbol, o.typography && `letras: ${o.typography}`, o.colors && `cor: ${o.colors}`, o.craft].filter(Boolean).join("; ")}`.slice(0, 520));
  return `${head}\n## Categoria deste pedido: ${categoryName(niche) || words.slice(0, 60)} (${mine.length} referência(s))\nTipos que mais aparecem: ${top(mine.map((o) => LOGO_KINDS[o.kind] ?? o.kind), 3).join(", ")}. Estilos: ${top(mine.map((o) => o.style), 4).join(", ")}.\nSiga o nível e a lógica destas, sem copiar nenhuma:\n${lines.join("\n")}`;
}

import { NICHE_LIST, nicheId } from "./categories.ts";
// Treino de branding: a IA lê cada referência (fachada, uniforme, veículo, embalagem, manual…) e escreve o manual que
// dirige os mockups. As melhores referências da mesma aplicação acompanham a geração, como exemplo de acabamento.
const clip = (s: unknown, n: number) => String(s ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
const arr = (v: unknown, n: number, len: number): string[] => (Array.isArray(v) ? v : []).map((x) => clip(x, len)).filter(Boolean).slice(0, n);

export const BRANDING_APPS: [string, string, RegExp][] = [
  ["fachada", "Fachada e letreiro", /fachada|letreiro|storefront|shop ?front|facade|signboard|placa da loja/i],
  ["uniforme", "Uniforme e vestuário", /uniforme|camiseta|camisa|avental|bon[eé]|jaqueta|t-?shirt|shirt|apron|cap\b|hoodie/i],
  ["veiculo", "Veículo e frota", /ve[ií]culo|carro|van|moto|caminh[aã]o|frota|vehicle|car\b|truck/i],
  ["embalagem", "Embalagem e produto", /embalagem|caixa|sacola|r[oó]tulo|copo|pote|garrafa|packag|box\b|bag\b|label|cup\b|bottle/i],
  ["papelaria", "Papelaria", /papelaria|cart[aã]o|timbrado|envelope|pasta|crach[aá]|stationery|business card|letterhead/i],
  ["brinde", "Brindes", /brinde|caneca|chaveiro|ecobag|garrafa t[eé]rmica|mug\b|keychain|tote/i],
  ["ambiente", "Ambiente interno e sinalização", /interior|recep[cç][aã]o|parede|sinaliza|totem|vitrine|reception|wall|signage/i],
  ["digital", "Redes sociais e telas", /rede social|instagram|post|celular|site|tela|app\b|social media|screen|phone/i],
  ["manual", "Manual de marca e sistema visual", /manual|brandbook|guia|paleta|tipografia|grid|identidade|guidelines/i],
];
const APP_IDS = new Set(BRANDING_APPS.map(([id]) => id));
export const appOf = (text: string) => BRANDING_APPS.find(([, , re]) => re.test(text))?.[0] ?? "";

export interface BrandingObs { niche?: string; summary: string; application: string; business: string; layout: string; color: string; materials: string; light: string; typography: string; quality: number; strengths: string[]; problems: string[] }

export const BRANDING_OBSERVE_SYSTEM = "Você é diretor de branding. Analisa peças reais de identidade visual aplicada e descreve, com precisão técnica, como a marca foi aplicada e o que faz a peça parecer real e profissional. Não invente o que não dá para ver. Responda SEMPRE em JSON válido, em português do Brasil.";
export function brandingObservePrompt(n: number) {
  return `Analise as ${n} imagens anexas, na ordem. Devolva JSON { "items": [ ${n} objetos ] }, cada um:
{ "niche": "o ramo da empresa, um destes ids: ${NICHE_LIST} (ou vazio)", "summary": "o que é a peça (1 frase)", "application": "uma de: ${BRANDING_APPS.map(([id]) => id).join(", ")}", "business": "ramo da empresa que aparece", "layout": "onde e em que tamanho a marca entra, grafismos, hierarquia", "color": "paleta e uso das cores", "materials": "materiais, acabamento e como a marca é impressa/bordada/montada", "light": "luz, ângulo e cenário da foto", "typography": "tipografia vista", "quality": 1 a 10, "strengths": ["até 4"], "problems": ["até 4"] }`;
}
export function sanitizeBrandingObs(raw: unknown, n: number): BrandingObs[] {
  const list = obj(raw).items;
  return (Array.isArray(list) ? list : []).slice(0, n).map((x) => {
    const r = obj(x);
    return {
      niche: nicheId(r.niche), summary: clip(r.summary, 240), application: APP_IDS.has(String(r.application)) ? String(r.application) : appOf(String(r.summary ?? "")), business: clip(r.business, 80), layout: clip(r.layout, 400), color: clip(r.color, 240), materials: clip(r.materials, 300), light: clip(r.light, 240), typography: clip(r.typography, 200),
      quality: Math.max(1, Math.min(10, Math.round(Number(r.quality)) || 5)), strengths: arr(r.strengths, 4, 160), problems: arr(r.problems, 4, 160),
    };
  });
}

export interface BrandingAnalysis { summary: string; layout: string[]; color: string[]; materials: string[]; photography: string[]; do: string[]; dont: string[]; applications: Record<string, { n: number; notes: string[] }> }
export const BRANDING_SYNTH_SYSTEM = `Você é diretor de branding. A partir das observações de peças de identidade visual (as marcadas [fraco] são exemplos do que evitar), escreve um manual curto e acionável para criar mockups no mesmo nível. Responda SOMENTE em JSON válido:
{ "summary": "2 a 3 frases", "layout": ["regras de aplicação da marca"], "color": ["regras de cor"], "materials": ["materiais e acabamento"], "photography": ["luz, ângulo e cenário"], "do": ["sempre"], "dont": ["nunca"], "applications": { "<id da aplicação>": ["como fazer bem esta aplicação"] } }`;
export function brandingSynthUser(list: BrandingObs[]) {
  return list.map((x, i) => `#${i + 1}${x.quality <= 4 ? " [fraco]" : ""} ${JSON.stringify(x)}`).join("\n").slice(0, 150_000);
}
export function sanitizeBrandingAnalysis(raw: unknown, counts: Record<string, number>): BrandingAnalysis {
  const r = obj(raw), a = obj(r.applications);
  return {
    summary: clip(r.summary, 600), layout: arr(r.layout, 10, 220), color: arr(r.color, 8, 220), materials: arr(r.materials, 8, 220), photography: arr(r.photography, 8, 220), do: arr(r.do, 10, 220), dont: arr(r.dont, 10, 220),
    applications: Object.fromEntries(Object.entries(a).filter(([k]) => APP_IDS.has(k)).map(([k, v]) => [k, { n: counts[k] ?? 0, notes: arr(v, 6, 220) }])),
  };
}
export function compileBrandingSkill(o: { name: string; isBase: boolean; analysis: BrandingAnalysis; refs: number; version: number; extra?: string | null }): string {
  const a = o.analysis;
  const L = (t: string, v?: string[]) => (v?.length ? `## ${t}\n${v.map((x) => `- ${x}`).join("\n")}` : "");
  return [
    `# TREINAMENTO DE BRANDING — ${o.isBase ? "geral da plataforma" : o.name} · v${o.version} (${o.refs} referências)`, a.summary,
    L("Aplicação da marca", a.layout), L("Cor", a.color), L("Materiais e acabamento", a.materials), L("Fotografia", a.photography), L("Sempre", a.do), L("Nunca", a.dont),
    ...Object.entries(a.applications).map(([k, v]) => L(BRANDING_APPS.find(([id]) => id === k)?.[1] ?? k, v.notes)),
    o.extra ? `## Regras extras\n${o.extra}` : "",
  ].filter(Boolean).join("\n\n");
}

/** as referências que acompanham uma cena: mesma aplicação, favoritas e melhores notas, sem repetir sempre as mesmas */
export function pickBrandingRefs<T extends { meta: unknown; favorite: boolean }>(pool: T[], sceneText: string, n = 2, niche = ""): T[] {
  const app = appOf(sceneText);
  if (!app) return [];
  const score = (x: T) => (niche && (x.meta as BrandingObs | null)?.niche === niche ? 30 : 0) + (x.favorite ? 20 : 0) + Number((x.meta as BrandingObs | null)?.quality ?? 0) + Math.random() * 4;
  return pool.filter((x) => (x.meta as BrandingObs | null)?.application === app && Number((x.meta as BrandingObs).quality) >= 6).map((x) => ({ x, s: score(x) })).sort((a, b) => b.s - a.s).slice(0, n).map((y) => y.x);
}

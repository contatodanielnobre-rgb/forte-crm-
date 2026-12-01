// SOMENTE NO SERVIDOR. O "kit" de uma pasta: tudo o que uma arte do Kaio precisa levar ao gerador — logo, cores, marcas
// parceiras, artes da campanha, fotos e as regras que a pessoa já ensinou (nos Studios e na memória). Nada é inventado:
// o que não for achado fica vazio e o Kaio pede à pessoa.
import type { PieceFont } from "./studio.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const hex = (v: unknown) => { const m = /#?[0-9a-f]{6}\b/i.exec(String(typeof v === "object" && v ? (v as Row).hex : v)); return m ? `#${m[0].replace("#", "").toLowerCase()}` : ""; };

export interface KitFile { path: string; label: string; role: string }
export interface Kit {
  company: string; segment: string; city: string; website: string; colors: string[]; cta: string; avoid: string;
  partners: string[]; logo: string; logoFrom: string; partnerFiles: KitFile[]; photos: KitFile[]; arts: string[];
  rules: { type: "do" | "dont" | "info"; text: string }[]; campaign: string;
  /** arte avulsa: agência escolhida, pedido para quem não é empresa cadastrada; nenhuma identidade vai junto */ loose?: boolean;
}
export const emptyKit = (company = ""): Kit => ({ company, segment: "", city: "", website: "", colors: [], cta: "", avoid: "", partners: [], logo: "", logoFrom: "", partnerFiles: [], photos: [], arts: [], rules: [], campaign: "" });

/** o que há no banco sobre a pasta (lido pelo servidor com o acesso da própria pessoa) */
export interface KitSources {
  brand: Row; /** logo marcada na identidade da pasta */ brandLogo?: string | null;
  /** criações de anúncio da pasta, a vinculada primeiro */ ads: Row[]; /** artes prontas de anúncios, a vinculada primeiro */ adArts: { project_id: string; path: string; favorite: boolean }[];
  /** Studios da pasta (sem os do agente), o ligado à campanha primeiro */ studios: Row[]; linkedId?: string | null;
}
export function buildKit(s: KitSources): Kit {
  const kit = emptyKit(clip(s.brand.name, 90));
  const own = (p: unknown) => { const v = String(p ?? ""); return v.startsWith(`${s.brand.id}/`) && !/(\.\.|\/\/|%|\\)/.test(v) ? v : ""; };
  kit.segment = clip(s.brand.segment, 120); kit.website = clip(s.brand.website, 200); kit.cta = clip(s.brand.cta, 40);
  kit.colors = arr(s.brand.colors).map(hex).filter(Boolean).slice(0, 5);
  const setLogo = (path: string, from: string) => { if (!kit.logo && path) { kit.logo = path; kit.logoFrom = from; } };
  if (s.brandLogo) setLogo(own(s.brandLogo), "identidade da pasta");
  // a campanha vinculada manda; sem vínculo, o que a pasta tiver de mais recente
  const ads = [...s.ads].sort((a, b) => Number(b.id === s.linkedId) - Number(a.id === s.linkedId));
  const studios = [...s.studios].sort((a, b) => Number(b.id === s.linkedId || b.source_id === s.linkedId) - Number(a.id === s.linkedId || a.source_id === s.linkedId));
  for (const p of ads) {
    const f = (p.form ?? {}) as Row, linked = p.id === s.linkedId;
    for (const i of arr(p.inputs) as Row[]) {
      const path = own(i.path); if (!path) continue;
      if (i.role === "logo") setLogo(path, linked ? "campanha vinculada" : `anúncio "${clip(p.name, 40)}"`);
      if (i.role === "partner" && kit.partnerFiles.length < 6 && (linked || !s.linkedId)) kit.partnerFiles.push({ path, label: clip(i.label || i.name, 60), role: "partner" });
      if (["product", "person", "place"].includes(i.role) && kit.photos.length < 4 && linked) kit.photos.push({ path, label: clip(i.label || i.name, 60), role: i.role });
    }
    kit.segment ||= clip(f.segment, 120); kit.city ||= clip(f.city, 80); kit.website ||= clip(f.website, 200); kit.cta ||= clip(f.cta, 40);
    if (linked || !kit.avoid) kit.avoid ||= clip(f.avoid, 300);
    if (!kit.colors.length) kit.colors = arr(f.colors).map(hex).filter(Boolean).slice(0, 5);
    if (!kit.partners.length) kit.partners = arr(f.partners).map((x) => clip(x, 40)).filter(Boolean).slice(0, 8);
    if (linked) kit.campaign = clip(f.request, 1500);
  }
  for (const st of studios) {
    for (const r of arr(st.refs) as Row[]) {
      const path = own(r.path); if (!path) continue;
      if (r.role === "logo") setLogo(path, `Studio "${clip(st.name, 40)}"`);
      if ((r.role === "style" || r.role === "art") && kit.arts.length < 3) kit.arts.push(path);
    }
    for (const l of arr(st.lessons) as Row[]) { const text = clip(l.text, 240); if (text && !kit.rules.some((x) => x.text.toLowerCase() === text.toLowerCase())) kit.rules.push({ type: l.type === "dont" ? "dont" : l.type === "info" ? "info" : "do", text }); }
    if (!kit.colors.length) kit.colors = arr(st.memory?.colors).map(hex).filter(Boolean).slice(0, 5);
  }
  // artes aprovadas: as favoritas e as da campanha vinculada primeiro
  const arts = [...s.adArts].sort((a, b) => Number(b.project_id === s.linkedId) * 2 + Number(b.favorite) - Number(a.project_id === s.linkedId) * 2 - Number(a.favorite));
  for (const a of arts) { const path = own(a.path); if (path && kit.arts.length < 3 && !kit.arts.includes(path)) kit.arts.push(path); }
  return kit;
}

const WEIGHT: Record<string, number> = { thin: 100, extralight: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };
const FAMILIES = ["Funnel Display", "Funnel Sans", "Inter Tight", "Inter", "Poppins", "Montserrat", "Manrope", "Space Grotesk", "Sora", "Outfit", "Urbanist", "Plus Jakarta Sans", "DM Sans", "Roboto", "Open Sans", "Lato", "Oswald", "Bebas Neue", "Anton", "Playfair Display", "Raleway", "Nunito", "Work Sans", "Archivo", "Unbounded", "Lexend", "Figtree", "Geist", "Syne", "Barlow Condensed", "Barlow", "League Spartan", "Kanit", "Rubik", "Ubuntu", "Merriweather", "Lora", "Cormorant Garamond", "DM Serif Display"];
/** "Inter Light e Inter Regular" → as fontes e pesos citados nas regras, para desenhar a amostra e travar no gerador */
export function fontsInRules(texts: string[]): PieceFont[] {
  const out: PieceFont[] = [];
  for (const text of texts) {
    // pedido negativo ("nunca use…") não vira fonte obrigatória
    for (const part of text.split(/(?<=[.;!?])\s+/)) {
      if (/^\s*(nunca|n[aã]o|evite|jamais|sem )/i.test(part)) continue;
      let family = "";
      const re = new RegExp(`(${FAMILIES.join("|")})|(extra\\s?light|extra\\s?bold|semi\\s?bold|thin|light|regular|medium|bold|black)`, "gi");
      for (const m of part.matchAll(re)) {
        if (m[1]) family = FAMILIES.find((f) => f.toLowerCase() === m[1].toLowerCase()) ?? m[1];
        else if (family) { const weight = WEIGHT[m[2].toLowerCase().replace(/\s/g, "")]; if (weight && !out.some((f) => f.family === family && f.weight === weight)) out.push({ family, weight }); }
      }
    }
  }
  return out.slice(0, 3);
}

export const rulesBlock = (rules: Kit["rules"]) => rules.filter((r) => r.type !== "info").map((r) => `- ${r.type === "dont" ? "NEVER" : "ALWAYS"}: ${r.text}`).join("\n");

/** o resumo que o planejador recebe: o que existe de verdade e o que falta */
export function kitSummary(kit: Kit) {
  const of = (t: string) => kit.rules.filter((r) => r.type === t).map((r) => `- ${r.text}`).join("\n");
  if (kit.loose) return [
    "ARTE AVULSA: não há empresa cadastrada para este pedido. Use só o nome, as cores e a logo que a pessoa disser ou anexar agora; NUNCA use nome, logo, cores ou assinatura da agência. Sem logo anexada, não invente uma.",
    of("do") ? `Regras ensinadas, SEMPRE:\n${of("do")}` : "",
    of("dont") ? `Regras ensinadas, NUNCA:\n${of("dont")}` : "",
    of("info") ? `Informações guardadas:\n${of("info")}` : "",
  ].filter(Boolean).join("\n");
  return [
    `Marca: ${kit.company}${kit.segment ? ` (${kit.segment})` : ""}. O nome da marca é só esse; "Kaio" é o seu nome e NUNCA aparece em arte.`,
    kit.logo ? `Logo: ENCONTRADA (${kit.logoFrom}); ela vai sozinha para o gerador quando "usar_logo" for true.` : `Logo: NÃO ENCONTRADA. Antes de propor imagens, avise e peça para a pessoa anexar a logo (ou confirme que pode ir só o nome escrito).`,
    kit.colors.length ? `Cores: ${kit.colors.join(", ")}` : "",
    kit.partners.length ? `Marcas/ferramentas parceiras desta pasta (o gerador desenha os símbolos oficiais quando você citar os nomes em "bullets"): ${kit.partners.join(", ")}` : "",
    kit.arts.length ? `Artes aprovadas: ${kit.arts.length} vão como referência de identidade.` : "",
    of("do") ? `Regras ensinadas, SEMPRE (obrigatórias em toda peça):\n${of("do")}` : "",
    of("dont") ? `Regras ensinadas, NUNCA:\n${of("dont")}` : "",
    of("info") ? `Informações guardadas:\n${of("info")}` : "",
  ].filter(Boolean).join("\n");
}

// Fontes e textos que o CLIENTE pediu nos anúncios. Usado no servidor (prompt) e no navegador (amostra de letras):
// os dois precisam chegar na mesma resposta. O pedido mais novo vale mais que o antigo.
import { FONT_LIBRARY } from "./fonts.ts";

export interface AdFont { family: string; weight: number }
export interface AdFontPlan {
  headline: AdFont | null; body: AdFont | null; button: AdFont | null
  /** true quando o cliente escreveu a fonte (no pedido ou num ajuste): não se troca */
  asked: { headline: boolean; body: boolean; button: boolean }
}

const EXTRA = ["Funnel Display", "Funnel Sans", "Inter", "Poppins", "Montserrat", "Roboto", "Open Sans", "Lato", "Nunito", "Nunito Sans", "Raleway", "Playfair Display", "Sora", "Manrope", "Outfit", "Plus Jakarta Sans", "DM Sans", "DM Serif Display", "Space Grotesk", "Urbanist", "Lexend", "Onest", "Geist", "Syne", "Unbounded", "Bricolage Grotesque", "Instrument Sans", "Instrument Serif", "Figtree", "Work Sans", "Kanit", "Rubik", "Exo 2", "Orbitron", "Rajdhani", "Archivo", "Archivo Black", "Cormorant Garamond", "Libre Baskerville", "Merriweather", "Dancing Script", "Pacifico", "Great Vibes", "Lobster", "Bebas Neue", "Oswald", "Anton", "League Spartan", "Quicksand", "Mulish", "Karla", "Jost", "Barlow", "Fira Sans", "Ubuntu", "Josefin Sans", "Public Sans", "Red Hat Display", "Schibsted Grotesk", "Host Grotesk", "Albert Sans"];
const NAMES = [...new Set([...EXTRA, ...FONT_LIBRARY.map((f) => f.family)])].sort((a, b) => b.length - a.length);

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const CONTEXT = /\b(fonte|fontes|font|fonts|tipografia|tipografias|letra|letras|typeface)\b/;
const BUTTON = /\b(botao|botoes|cta|button)\b|saiba mais|compre agora|chame no whats|fale conosco/;
const TITLE = /\b(titulo|titulos|headline|chamada|principal|manchete|grande)\b/;
const BODY = /\b(demais|restante|resto|apoio|corpo|subtitulo|secundario|secundarios|descricao|legenda|nomes?|outros textos|textos? (menores?|pequenos?))\b|\btexto demais\b/;
const WEIGHTS: [RegExp, number][] = [[/^\W*(extra ?bold|ultra ?bold)/, 800], [/^\W*(semi ?bold|demi ?bold)/, 600], [/^\W*(extra ?light|ultra ?light)/, 200], [/^\W*(black|heavy)/, 900], [/^\W*(bold|negrito)/, 700], [/^\W*(medium|media)/, 500], [/^\W*(light|fina|fino|leve)/, 300], [/^\W*(thin)/, 100], [/^\W*(regular|normal)/, 400]];

/** fontes citadas num trecho, na ordem em que aparecem */
export function fontsIn(segment: string): (AdFont & { at: number; weighted: boolean })[] {
  const s = plain(segment); const context = CONTEXT.test(s);
  const found: (AdFont & { at: number; end: number; weighted: boolean })[] = [];
  const look = (family: string, alias: string) => {
    const re = new RegExp(`(?<![a-z0-9])${plain(alias).replace(/ /g, "[ -]?")}(?![a-z0-9])`, "g");
    for (const m of s.matchAll(re)) {
      const at = m.index ?? 0, end = at + m[0].length;
      if (found.some((f) => at < f.end && end > f.at)) continue;
      // nome de uma palavra só ("Anton", "Outfit") só conta quando o trecho fala de fonte
      if (!alias.includes(" ") && !context) continue;
      const w = WEIGHTS.find(([r]) => r.test(s.slice(end, end + 18)));
      found.push({ family, weight: w ? w[1] : 0, weighted: !!w, at, end });
    }
  };
  for (const n of NAMES) look(n, n);
  if (context) look("Funnel Display", "funnel");
  return found.sort((a, b) => a.at - b.at).map(({ end: _end, ...f }) => f);
}

const parseType = (hint: string | undefined, dflt: number): AdFont | null => {
  const f = fontsIn(`fonte ${hint ?? ""}`)[0];
  return f ? { family: f.family, weight: f.weight || dflt } : null;
};

/** `texts`: o pedido original e depois cada ajuste, do mais antigo para o mais novo */
export function adFontPlan(texts: string[], type?: { headline?: string; body?: string } | null, company?: { title: string; body: string } | null): AdFontPlan {
  const plan: AdFontPlan = { headline: parseType(type?.headline, 700), body: parseType(type?.body, 400), button: null, asked: { headline: false, body: false, button: false } };
  // fonte cadastrada na empresa vale como pedida; o que a pessoa escrever no pedido ou no ajuste passa por cima
  if (company?.title) { plan.headline = { family: company.title, weight: 700 }; plan.asked.headline = true; }
  if (company?.body) { plan.body = { family: company.body, weight: 400 }; plan.asked.body = true; }
  const set = (role: "headline" | "body" | "button", f: AdFont & { weighted: boolean }) => {
    const before = plan[role];
    const keep = before && before.family === f.family ? before.weight : role === "body" ? 400 : 700;
    plan[role] = { family: f.family, weight: f.weighted ? f.weight : keep }; plan.asked[role] = true;
  };
  for (const text of texts) {
    for (const segment of String(text ?? "").split(/\n+|(?<=[.;!?])\s+/)) {
      const list = fontsIn(segment); if (!list.length) continue;
      const s = plain(segment);
      const different = list.filter((f, i) => list.findIndex((x) => x.family === f.family) === i);
      if (different.length >= 2) {
        // "usando as fontes Funnel Display e Inter": a primeira é a do título, a segunda a do texto
        set("headline", different[0]); set("body", different[1]); continue;
      }
      const f = list[0];
      // o que está entre aspas é o texto da arte, não indica de que parte se fala (menos o do botão)
      const noQuotes = s.replace(/["“][^"”]*["”]/g, " ");
      if (BUTTON.test(noQuotes) || (BUTTON.test(s) && !TITLE.test(noQuotes))) set("button", f);
      else if (TITLE.test(noQuotes)) set("headline", f);
      else if (BODY.test(noQuotes) || /\btextos?\b/.test(noQuotes)) set("body", f);
      else { set("headline", f); if (/\b(tudo|todos|todas|inteiro|toda a arte)\b/.test(noQuotes)) { set("body", f); set("button", f); } }
    }
  }
  if (!plan.button && plan.headline) plan.button = { ...plan.headline };
  return plan;
}

/** O título que o cliente escreveu entre aspas no pedido ("o texto principal ... \"X\"") */
export function quotedHeadline(request: string): string {
  const m = /(texto principal|t[ií]tulo|headline|chamada principal|texto grande)[^"“”\n]{0,90}["“]\s*([^"”\n]{3,90}?)\s*["”]/i.exec(request ?? "");
  return m ? m[2] : "";
}

const VAGUE = /serif|grotesc|script|manuscrit|limpa|moderna|elegante|negrito|caixa|fonte|similar|parecida|it[aá]lic|\+|\(/i;
/** As fontes cadastradas na empresa ("Padrão da empresa"). Descrições ("serifada elegante") não contam: só nome de fonte. */
export function companyFonts(b?: { fonts?: unknown; font_prefs?: unknown } | null): { title: string; body: string } {
  const f = (b?.fonts ?? {}) as { title?: unknown; body?: unknown };
  const list = ((b?.font_prefs as { list?: unknown } | null)?.list ?? []) as unknown[];
  const name = (v: unknown) => {
    const s = String(v ?? "").trim();
    if (!s) return "";
    const known = fontsIn(`fonte ${s}`)[0]?.family;
    return known ?? (/^[A-Z][A-Za-z0-9]*( [A-Z0-9][A-Za-z0-9]*){0,3}$/.test(s) && !VAGUE.test(s) ? s : "");
  };
  const picked = (Array.isArray(list) ? list : []).map(name).filter(Boolean);
  return { title: name(f.title) || picked[0] || "", body: name(f.body) || picked[1] || "" };
}

export const weightName = (w: number) => ({ 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" } as Record<number, string>)[w] ?? String(w);

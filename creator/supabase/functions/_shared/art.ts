// O "estúdio do carrossel": antes de gerar, um diretor de arte (IA que VÊ as imagens do treino) define um sistema visual
// único para o carrossel inteiro (cor de destaque exata, fontes, grade, personagens) e a direção detalhada de cada slide.
// A ficha é feita uma vez, fica guardada e é reaproveitada na geração e nos ajustes pedidos pelo cliente.

export interface ArtColor { hex: string; role: string }
export interface ArtSlide { idx: number; refs: string[]; emulate: string; direction: string }
export interface Art {
  version: 1
  summary: string
  accent: string
  palette: ArtColor[]
  fonts: { title: string; highlight: string; body: string }
  layout: string
  photo: string
  characters: string
  rules: string[]
  slides: ArtSlide[]
}
export interface ArtSlideInput { idx: number; role?: string | null; text?: string | null; notes?: string | null }

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const HEX = /^#[0-9a-f]{6}$/i;

export function artSystem(o: { brandName: string; base?: string | null; brand?: string | null; refs: number; identity?: number }): string {
  return [
    `Você é o diretor de arte sênior de uma agência de criação. Vai preparar o carrossel da marca "${o.brandName}" ANTES de as imagens serem geradas.`,
    o.base ? `# SKILL BASE\n${o.base.slice(0, 12000)}` : "",
    o.brand ? `# SKILL DA MARCA (tem prioridade)\n${o.brand.slice(0, 12000)}` : "",
    o.refs ? `Você recebe ${o.refs} IMAGENS DE REFERÊNCIA do treino, numeradas. Elas são o padrão a seguir: estude letras, composição, hierarquia, tratamento de foto, cores e acabamento.` : "Não há imagens de referência: siga a skill à risca.",
    o.identity ? `# IDENTIDADE VISUAL DO CLIENTE (manda no sistema visual)\nAlém das referências do treino, você recebe ${o.identity} IMAGENS marcadas "Identidade", que são artes que o cliente JÁ USA e quer ver seguidas. Extraia delas, com precisão, a cor de destaque, a paleta, as fontes (nome e peso), a grade, o layout e o acabamento: o sistema visual (accent, palette, fonts, layout, photo) tem de ser o DELAS, não um inventado. As referências do treino só mostram nível de execução e ideias. Em "direction" de cada slide, diga qual layout da identidade usar e como encaixar o conteúdo daquele slide nele (você continua pensando o conteúdo; a identidade só define a forma).` : "",
    "# SUA TAREFA\n1. Defina UM sistema visual fixo para o carrossel inteiro: UMA única cor de destaque (hex exato) usada em TODOS os slides, a mesma paleta, as mesmas 2 ou 3 fontes (só o nome da fonte e o peso) nos mesmos papéis, a mesma grade e o mesmo tratamento de foto.\n2. Para CADA slide, escolha de 1 a 3 referências (pelos números) que ele deve emular e diga exatamente o quê.\n3. Para CADA slide, escreva em INGLÊS uma direção de arte muito detalhada (150 a 260 palavras): composição, posição e tamanho de cada bloco de texto, hierarquia, qual palavra recebe o destaque, enquadramento, ângulo, lente, luz, fundo, elementos e texturas.\n4. Personagens: a mesma pessoa em todos os slides em que aparecer, mas SEMPRE uma foto diferente (outra pose, ângulo, expressão, enquadramento e cenário). Nunca repita a mesma foto ou pose em dois slides.\n5. Não crie nem altere textos: o texto de cada slide já está definido.\n6. Se a direção pedida num slide citar cores ou fontes que brigam com o sistema, o sistema vence.",
    'Responda SOMENTE JSON: {"summary":"2 frases em português sobre o visual","accent":"#RRGGBB","palette":[{"hex":"#RRGGBB","role":"fundo|texto|destaque|apoio"}],"fonts":{"title":"","highlight":"","body":""},"layout":"","photo":"","characters":"","rules":["regras que valem para todos os slides"],"slides":[{"idx":1,"refs":[2,5],"emulate":"","direction":""}]}',
  ].filter(Boolean).join("\n\n");
}

export function artUser(o: { request?: string | null; slides: ArtSlideInput[] }): string {
  return [
    o.request ? `PEDIDO ORIGINAL:\n${o.request.slice(0, 6000)}` : "",
    "SLIDES:",
    ...o.slides.map((s) => `--- Slide ${s.idx}${s.role ? ` (${s.role})` : ""}\nTexto na arte: ${clip(s.text, 900) || "(sem texto)"}${s.notes ? `\nDireção pedida: ${clip(s.notes, 900)}` : ""}`),
  ].filter(Boolean).join("\n\n");
}

/** confere e limpa a resposta; números das referências viram os ids */
export function sanitizeArt(raw: unknown, refIds: string[]): Art | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const palette = (Array.isArray(r.palette) ? r.palette : []).map((c) => ({ hex: clip((c as ArtColor)?.hex, 7).toUpperCase(), role: clip((c as ArtColor)?.role, 30) })).filter((c) => HEX.test(c.hex)).slice(0, 8);
  const accentRaw = clip(r.accent, 7).toUpperCase();
  const accent = HEX.test(accentRaw) ? accentRaw : palette.find((c) => /destaque|accent/i.test(c.role))?.hex ?? "";
  const f = (r.fonts ?? {}) as Record<string, unknown>;
  const slides = (Array.isArray(r.slides) ? r.slides : []).map((s) => {
    const x = s as Record<string, unknown>;
    const refs = (Array.isArray(x.refs) ? x.refs : []).map((n) => refIds[Number(n) - 1]).filter((v): v is string => !!v);
    return { idx: Number(x.idx), refs: [...new Set(refs)].slice(0, 3), emulate: clip(x.emulate, 600), direction: clip(x.direction, 2400) };
  }).filter((s) => Number.isInteger(s.idx) && s.idx > 0).slice(0, 20);
  if (!accent && !palette.length && !slides.length) return null;
  return {
    version: 1, summary: clip(r.summary, 500), accent, palette,
    fonts: { title: clip(f.title, 120), highlight: clip(f.highlight, 120), body: clip(f.body, 120) },
    layout: clip(r.layout, 700), photo: clip(r.photo, 700), characters: clip(r.characters, 600),
    rules: (Array.isArray(r.rules) ? r.rules : []).map((x) => clip(x, 300)).filter(Boolean).slice(0, 10), slides,
  };
}

/** o sistema visual escrito para o gerador de imagem */
export function artSystemBlock(a: Art): string {
  return [
    "# SISTEMA VISUAL FIXO DESTE CARROSSEL (tem prioridade sobre qualquer cor ou fonte citada em outro trecho)",
    a.accent ? `Cor de destaque ÚNICA: ${a.accent}. Use exatamente este tom em todo destaque; nunca outro tom parecido (nem mais claro, nem bege, nem marrom).` : "",
    a.palette.length ? `Paleta: ${a.palette.map((c) => `${c.hex}${c.role ? ` (${c.role})` : ""}`).join(", ")}` : "",
    [a.fonts.title && `título ${a.fonts.title}`, a.fonts.highlight && `destaque ${a.fonts.highlight}`, a.fonts.body && `corpo ${a.fonts.body}`].filter(Boolean).length ? `Fontes: ${[a.fonts.title && `título ${a.fonts.title}`, a.fonts.highlight && `destaque ${a.fonts.highlight}`, a.fonts.body && `corpo ${a.fonts.body}`].filter(Boolean).join(" · ")}` : "",
    a.layout ? `Grade e composição: ${a.layout}` : "",
    a.photo ? `Fotografia: ${a.photo}` : "",
    a.characters ? `Personagens: ${a.characters}` : "",
    a.rules.length ? `Regras:\n- ${a.rules.join("\n- ")}` : "",
  ].filter(Boolean).join("\n");
}

/** o bloco completo de um slide: sistema + direção de arte dele */
export function artBlock(a: Art, idx: number, o: { hasCast?: boolean; hasStyleRefs?: boolean } = {}): string {
  const s = a.slides.find((x) => x.idx === idx);
  return [
    artSystemBlock(a),
    o.hasCast ? "A foto do personagem serve SÓ para reconhecer a pessoa (rosto, cabelo, pele, traços). NÃO copie a pose, o ângulo, o enquadramento, a expressão nem o fundo dela: crie uma foto nova e diferente das dos outros slides." : "",
    s?.direction ? `# DIREÇÃO DE ARTE DESTE SLIDE\n${s.direction}` : "",
    s?.emulate && o.hasStyleRefs ? `Das referências de estilo anexadas, emule: ${s.emulate}` : "",
  ].filter(Boolean).join("\n\n");
}

export interface ChatUsage { prompt_tokens?: number; completion_tokens?: number }
/** pergunta a um modelo de texto com visão e devolve o JSON. Estoura o tempo em vez de prender a função. */
export async function chatJson(o: { key: string; model: string; system: string; parts: unknown[]; timeoutMs: number; base?: string }): Promise<{ data: unknown; usage: ChatUsage | null }> {
  const res = await fetch(`${o.base ?? "https://api.openai.com/v1"}/chat/completions`, {
    method: "POST", headers: { Authorization: `Bearer ${o.key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(o.timeoutMs),
    body: JSON.stringify({ model: o.model, messages: [{ role: "system", content: o.system }, { role: "user", content: o.parts }], response_format: { type: "json_object" } }),
  });
  if (!res.ok) throw new Error(`OpenAI (texto): ${res.status} ${(await res.text()).slice(0, 500)}`);
  const j = await res.json();
  return { data: JSON.parse(j?.choices?.[0]?.message?.content ?? "{}"), usage: j?.usage ?? null };
}

/** escolhe as referências que o diretor de arte vai ver: favoritas, as do estilo pedido e um pouco de tudo */
export function artCandidates<T extends { id: string; favorite?: boolean | null; tags?: string[] | null }>(list: T[], style: string | null, n: number): T[] {
  const rank = (a: T) => (a.favorite ? 0 : 2) + (style && (a.tags ?? []).includes(style) ? -1 : 0);
  const top = [...list].sort((x, y) => rank(x) - rank(y)).slice(0, Math.ceil(n / 2));
  const rest = list.filter((a) => !top.includes(a));
  const step = Math.max(1, rest.length / Math.max(1, n - top.length));
  const spread: T[] = [];
  for (let i = 0; i < rest.length && spread.length < n - top.length; i += step) spread.push(rest[Math.floor(i)]);
  return [...top, ...spread];
}

// Estúdio de datas comemorativas: o que a IA lê no treino de cada data e como ela dirige a arte de uma empresa.
// O manual (skill) e a direção ficam só no servidor; o cliente recebe a arte pronta.
import type { Art } from "./art.ts";

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const HEX = /^#[0-9a-f]{6}$/i;

export function trainSystem(event: string, year: number) {
  return [
    `Você é diretor de arte e está treinando a IA de uma plataforma para criar artes de ${event} (${year}) para empresas brasileiras.`,
    "Você recebe imagens de referência escolhidas pelo dono da plataforma. Estude: composição e hierarquia, tipografia, paleta e como ela conversa com a data, fotografia e ilustração, elementos temáticos, texturas, luz, espaço para logo e texto, o que diferencia as melhores.",
    "Escreva um MANUAL prático e específico (800 a 1500 palavras, em português) que permita criar artes novas no mesmo nível para qualquer empresa, sem copiar nenhuma imagem: inclua regras de composição, 4 a 6 caminhos visuais diferentes, paletas em hex, estilos de letra, elementos e como adaptar a logo da empresa à data (ex.: logo escura em fundo escuro deve virar branca ou dourada, mantendo a forma exata).",
    'Responda SOMENTE JSON: {"manual":"","summary":"2 frases","paths":["nome curto de cada caminho visual"]}',
  ].join("\n\n");
}

export function planSystem(o: { event: string; day: string; manual: string; brandName: string; refs: number; logos: number; identity?: number }) {
  return [
    `Você é o diretor de arte do estúdio de ${o.event} (${o.day}). Vai planejar UMA arte para a empresa "${o.brandName}".`,
    `# MANUAL DO TREINO DESTA DATA\n${o.manual.slice(0, 12000)}`,
    o.refs ? `Você recebe ${o.refs} referências do treino, numeradas. Escolha de 1 a 3 para a arte emular (estilo, nunca cópia).` : "Não há imagens de referência: siga o manual.",
    o.identity ? `# IDENTIDADE VISUAL DO CLIENTE (obrigatória)\nVocê também recebe ${o.identity} artes marcadas "Identidade", que a empresa já usa e quer ver seguidas: mesma família de fontes, paleta, grade e acabamento. A data entra como TEMA (elementos, clima, texto), mas a forma é a da identidade dela; em "fonts" e "palette" use as dela. As referências do treino da data só dão ideias de execução.` : "",
    o.logos ? `Você também recebe ${o.logos} versão(ões) da logo da empresa. Decida como a logo aparece para combinar com a data e o fundo (se a logo escura não combina, use-a em branco ou dourado, mantendo exatamente a forma e as letras).` : "A empresa não enviou logo: escreva o nome dela com elegância.",
    "# TAREFA\nUse as cores da empresa quando combinarem; senão, as da data com um toque da marca. Escreva o texto que vai na arte (curto, sem inventar preços, datas, descontos ou promessas que a pessoa não informou). Escreva em INGLÊS uma direção de arte muito detalhada (180 a 300 palavras): composição, posição e tamanho de cada bloco, tipografia, elementos temáticos, fotografia ou ilustração, luz, fundo, onde entra a logo e em que cor.",
    'Responda SOMENTE JSON: {"slide_text":"texto exato em português, com quebras de linha","accent":"#RRGGBB","palette":[{"hex":"#RRGGBB","role":""}],"fonts":{"title":"","highlight":"","body":""},"refs":[1],"emulate":"","logo_note":"em inglês, como renderizar a logo","logo_index":1,"direction":""}',
  ].join("\n\n");
}

export interface FestivePlan { text: string; art: Art; logoIndex: number }
export function readPlan(raw: unknown, refIds: string[]): FestivePlan | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!r) return null;
  const direction = clip(r.direction, 2600), text = clip(r.slide_text, 600);
  if (!direction) return null;
  const palette = (Array.isArray(r.palette) ? r.palette : []).map((c) => ({ hex: clip((c as { hex?: string })?.hex, 7).toUpperCase(), role: clip((c as { role?: string })?.role, 30) })).filter((c) => HEX.test(c.hex)).slice(0, 8);
  const f = (r.fonts ?? {}) as Record<string, unknown>;
  const refs = (Array.isArray(r.refs) ? r.refs : []).map((n) => refIds[Number(n) - 1]).filter((v): v is string => !!v);
  const note = clip(r.logo_note, 400);
  return {
    text, logoIndex: Math.max(1, Math.round(Number(r.logo_index) || 1)),
    art: {
      version: 1, summary: "", accent: HEX.test(clip(r.accent, 7)) ? clip(r.accent, 7).toUpperCase() : "", palette,
      fonts: { title: clip(f.title, 100), highlight: clip(f.highlight, 100), body: clip(f.body, 100) },
      layout: "", photo: "", characters: "",
      rules: [note ? `Logo: ${note}` : "", "A logo da empresa mantém exatamente a forma e as letras; só a cor pode mudar para combinar com a data.", "Não invente preços, descontos, datas ou contatos."].filter(Boolean),
      slides: [{ idx: 1, refs: [...new Set(refs)].slice(0, 3), emulate: clip(r.emulate, 600), direction }],
    },
  };
}

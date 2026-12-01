// SOMENTE NO SERVIDOR. Agência e empresa.
// O treino geral (o "cérebro") foi escrito dentro da pasta de uma agência: junto da técnica, ele carrega nome, público,
// cores, tom e assinatura dela. Quem cria para uma EMPRESA recebe só a técnica. A identidade da agência entra apenas
// nos posts da própria agência.

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

export const isAgency = (b: Row | null | undefined) => b?.kind === "agency";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** seções que dizem QUEM é a agência (e não como se faz uma boa peça) */
const IDENTITY = [/^identidade/, /^paleta/, /^tipografia$/, /^fontes da marca/, /^sobre a empresa/, /^voz e tom/, /^chamada para acao/, /^hashtags/, /^missao e voz/, /^contexto da agencia/];

export const CRAFT_ONLY_NOTE = "(Padrão técnico: ensina COMO fazer. Nome, cores, fontes, logo, público, tom de voz, @, chamada e assinatura vêm SEMPRE da empresa do pedido. Nunca use nome, paleta, público ou assinatura de quem escreveu este padrão.)";

/** o documento do treino geral sem a identidade de quem o escreveu */
export function craftOnly(doc: unknown): string {
  const text = String(doc ?? "").trim();
  if (!text) return "";
  const out: string[] = [];
  let skip = 0;
  for (const line of text.split("\n")) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      if (level === 1) { skip = 0; continue; } // o título traz o nome da agência
      if (skip && level > skip) continue;
      skip = IDENTITY.some((re) => re.test(fold(h[2]).replace(/^\d+[.)]\s*/, "").trim())) ? level : 0;
      if (skip) continue;
    } else if (skip) continue;
    const plain = fold(line);
    if (/^\s*[-*]?\s*\**(uso de cor|texto)\**\s*:/.test(plain)) continue; // cores e jeito de escrever da agência
    if (/^diretrizes gerais da|fala com dono|sua agencia faz/.test(plain.trim())) continue;
    out.push(line
      .replace(/\s*\((?:preto|off-?white)[^)]*\)/gi, " (nas cores da empresa)")
      .replace(/\s*de marketing, branding e estrat[eé]gia de conte[uú]do,?/gi, "")
      .replace(/\b(d[ao]) Forte( Company)?\b/g, "$1 casa")
      .replace(/\bForte Company\b/g, "a casa"));
  }
  const body = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return body ? `${CRAFT_ONLY_NOTE}\n\n${body}` : "";
}

/** o questionário da agência sem quem ela é: sobram o idioma, as redes e as regras de cada criador */
export function craftNotes<T>(notes: T): T {
  if (!notes || typeof notes !== "object") return notes;
  const { company: _c, audience: _a, objectives: _o, ...rest } = notes as Row;
  return rest as T;
}

/** o treino geral do jeito certo para quem está pedindo: a própria pasta da casa recebe inteiro */
export const houseDoc = (brand: Row | null | undefined, doc: unknown) => (brand?.is_base ? String(doc ?? "") : craftOnly(doc));

export const AGENCY_SKILL = `# SKILL: POSTS DE AGÊNCIA (a agência falando de si para conseguir e manter clientes)
Aqui quem aparece é a AGÊNCIA: o nome, a logo, as cores, as letras e o tom são os dela. Quem lê é um dono de negócio decidindo se contrata.

## Tipos de peça (escolha o que o pedido pede; em série, varie)
- Portfólio: um trabalho feito, mostrado grande (a arte anexada em tela de celular, em grade ou em quadro). Uma linha dizendo o que era e o que foi feito.
- Antes e depois: dividido ao meio, o mesmo ponto de vista, diferença óbvia sem precisar explicar.
- "Sua empresa precisa disso": uma dor concreta do dono (perfil parado, anúncio que gasta e não vende, identidade que muda a cada post) e o serviço que resolve.
- Serviço: um serviço por peça, com o que entra e para quem é.
- Bastidores e processo: como o trabalho acontece, em passos curtos, com foto real quando houver.
- Prova: resultado, depoimento ou número SÓ quando a pessoa informar; sem isso, não existe.
- Opinião de quem entende: um erro comum do mercado e a forma certa, com posição clara.
- Abertura de vagas para clientes: quantas vagas e até quando só se informado; botão para conversar.

## Direção de arte
- Cara de estúdio de design: grade editorial, tipografia grande com contraste de peso, muito respiro, trabalho real como protagonista.
- Mostrar o trabalho vale mais que ilustrar o assunto. Sem arte anexada, a tipografia é a protagonista.
- Evite o clichê de marketing: foguete, megafone, gráfico subindo, curtida em 3D, aperto de mão de banco de imagem, ímã atraindo bonecos, cérebro neon.
- Carrossel de caso: capa com a pergunta ou o contraste; o cenário; o que foi feito; as peças; o resultado informado; convite.

## Nunca
- Inventar cliente, logo de cliente, número, prazo, prêmio ou depoimento. Marca de cliente só aparece quando a pessoa anexar ou citar.
- Usar a identidade de um cliente como se fosse a da agência.
- Chamada vaga ("saiba mais sobre nós"): diga o que a pessoa ganha e como falar com a agência.`;

/** aviso que acompanha referências de estilo: o que for identidade de outra marca não passa para a peça */
export const FOREIGN_IDENTITY = "Qualquer logo, nome, @, selo ou paleta que apareça nas referências é de OUTRA marca: aproveite só a técnica (grade, hierarquia, luz, acabamento) e use apenas a identidade da marca deste pedido.";

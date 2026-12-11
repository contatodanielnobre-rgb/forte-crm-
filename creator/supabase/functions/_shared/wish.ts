// Regra do "pedido livre" (campo "O que você quer na/no ___") e das imagens etiquetadas, igual para todas as ferramentas.
// A IA trata o pedido como instrução explícita que vale mais que as escolhas automáticas, mas combina com elas e decide o que faltou.
export const WISH_LABEL = "PEDIDO LIVRE DO USUÁRIO";

export function wishRule(o: { what: string; tags?: string }): string {
  return `PEDIDO LIVRE E IMAGENS ETIQUETADAS (regra do usuário, inegociável): se existir "${WISH_LABEL}", ele é a IDEIA do usuário para ${o.what}, escrita com as palavras dele, e vale MAIS do que qualquer escolha marcada como "a IA decide" ou automática. Faça assim: (1) EXTRAIA tudo que ele pediu (elementos, o lugar de cada coisa, texto, clima, cores) e garanta que TODOS esses elementos apareçam; (2) INTERPRETE em vez de copiar: ele pode não saber dizer em termos de design, então traduza o desejo em direção de arte profissional (enquadramento, escala, hierarquia, contraste) e melhore o que ele disse sem desrespeitar; (3) COMBINE com as outras respostas: o que o pedido livre não toca continua valendo e o que ninguém definiu VOCÊ decide (ex.: se ele não falou de cores e a cor está automática, escolha pelo assunto e pelas referências, respeitando os elementos pedidos); (4) se o pedido livre contradisser uma escolha explícita dos outros passos, o pedido livre vence, exceto um texto exato digitado, que só muda se o pedido livre trouxer outro texto. ${o.tags ?? ""}A ORDEM da lista de imagens é a prioridade: a primeira pesa mais.`;
}

/** o bloco com o pedido livre, para o formulário (ideação) e para o prompt da imagem */
export const wishLine = (wish: string | undefined | null): string => (wish && wish.trim() ? `- ${WISH_LABEL} (a ideia dele, nas palavras dele; veja a regra do pedido livre na sua tarefa): ${wish.trim().slice(0, 3000)}` : "");

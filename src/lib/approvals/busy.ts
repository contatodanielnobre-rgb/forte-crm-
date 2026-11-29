"use client";
/* No Next, atualizar a tela (router.refresh) enquanto uma ação do servidor ainda está rodando faz a resposta dela se
   perder, e o botão fica girando para sempre. As atualizações automáticas perguntam aqui antes. */
let running = 0;

export async function holdRefresh<T>(work: () => Promise<T>) {
  running++;
  try { return await work(); } finally { running--; }
}
export const canRefresh = () => running === 0;

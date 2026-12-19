"use server";
import { decide, decideStage, findByToken, itemsOf, publicView, SocialError } from "@/lib/social/core";
import type { PublicCampaign, Stage } from "@/lib/social/shared";

const fail = (e: unknown, where: string) => {
  if (e instanceof SocialError) return { error: e.message };
  console.error(where, e);
  return { error: "Não consegui salvar agora. Tente de novo em instantes." };
};

/** resposta do cliente para uma semana; quem tem o link pode responder (e mudar a resposta) */
export async function respondAction(token: string, itemId: string, decision: "APROVADO" | "AJUSTE", comment: string): Promise<{ data?: PublicCampaign; error?: string }> {
  try {
    if (decision !== "APROVADO" && decision !== "AJUSTE") throw new SocialError("Resposta inválida.");
    const c = await findByToken(String(token));
    if (!c) throw new SocialError("Este link não existe mais. Peça um novo à Forte Company.", 404);
    await decide(c, String(itemId), decision, String(comment ?? ""));
    return { data: await publicView(c, await itemsOf(c.id)) };
  } catch (e) { return fail(e, "social respond"); }
}

/** registro da avaliação da etapa inteira: identificação + Aprovado/Ajustar em cada item */
export async function submitReviewAction(token: string, stage: Stage, answers: { itemId: string; decision: "APROVADO" | "AJUSTE"; comment: string }[], reviewer: { name: string; contact: string }, general: string): Promise<{ data?: PublicCampaign; error?: string }> {
  try {
    if (stage !== "ROTEIRO" && stage !== "ENTREGA") throw new SocialError("Etapa inválida.");
    if (!Array.isArray(answers) || answers.length > 100) throw new SocialError("Resposta inválida.");
    const c = await findByToken(String(token));
    if (!c) throw new SocialError("Este link não existe mais. Peça um novo à Forte Company.", 404);
    await decideStage(c, stage, answers, { name: String(reviewer?.name ?? ""), contact: String(reviewer?.contact ?? "") }, String(general ?? ""));
    const fresh = await findByToken(String(token));
    return { data: await publicView(fresh ?? c, await itemsOf(c.id)) };
  } catch (e) { return fail(e, "social review"); }
}

"use server";
import { decide, findByToken, itemsOf, publicView, SocialError } from "@/lib/social/core";
import type { PublicCampaign } from "@/lib/social/shared";

/** resposta do cliente para uma semana; quem tem o link pode responder (e mudar a resposta) */
export async function respondAction(token: string, itemId: string, decision: "APROVADO" | "AJUSTE", comment: string): Promise<{ data?: PublicCampaign; error?: string }> {
  try {
    if (decision !== "APROVADO" && decision !== "AJUSTE") throw new SocialError("Resposta inválida.");
    const c = await findByToken(String(token));
    if (!c) throw new SocialError("Este link não existe mais. Peça um novo à Forte Company.", 404);
    await decide(c, String(itemId), decision, String(comment ?? ""));
    return { data: await publicView(c, await itemsOf(c.id)) };
  } catch (e) {
    if (e instanceof SocialError) return { error: e.message };
    console.error("social respond", e);
    return { error: "Não consegui salvar agora. Tente de novo em instantes." };
  }
}

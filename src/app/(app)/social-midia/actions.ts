"use server";
import { revalidatePath } from "next/cache";
import { and, eq, isNull, like } from "drizzle-orm";
import { db, t } from "@/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createId } from "@/lib/id";
import { asKind, CAPTION_MAX, cleanMedia, cleanUrl, CONTENT_MAX, NOTICE_MAX, STAGES, TITLE_MAX, WEEKS, type Stage } from "@/lib/social/shared";

const PERM = "approvals.manage" as const;
const str = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? "").trim().slice(0, max);

async function campaignFields(fd: FormData) {
  const clientId = str(fd, "clientId", 40) || null;
  let clientName = str(fd, "clientName", 160);
  if (clientId) {
    const [c] = await db.select({ name: t.clients.name, company: t.clients.company }).from(t.clients).where(eq(t.clients.id, clientId));
    if (!c) throw new Error("Cliente não encontrado.");
    clientName = clientName || c.company || c.name;
  }
  if (!clientName) throw new Error("Escolha o cliente ou digite o nome dele.");
  const name = str(fd, "name", 160);
  if (!name) throw new Error("Dê um nome para a campanha.");
  const responsibleId = str(fd, "responsibleId", 40) || null;
  const notice = str(fd, "notice", NOTICE_MAX) || null;
  return { clientId, clientName, name, responsibleId, notice };
}

export async function createSocialCampaign(fd: FormData): Promise<{ id?: string; error?: string }> {
  try {
    const user = await requirePermission(PERM);
    const fields = await campaignFields(fd);
    const id = createId();
    await db.transaction(async (tx) => {
      await tx.insert(t.socialCampaigns).values({ id, token: createId(32), ...fields, createdBy: user.id });
      await tx.insert(t.socialItems).values(STAGES.flatMap((stage) => WEEKS.map((week) => ({
        campaignId: id, stage, week,
        content: str(fd, `${stage}-${week}-content`, CONTENT_MAX) || null,
        kind: asKind(fd.get(`${stage}-${week}-kind`)),
        driveUrl: stage === "ENTREGA" ? cleanUrl(fd.get(`${stage}-${week}-drive`)) : null,
      }))));
    });
    await audit(user.id, "create", "social_campaign", id, `Campanha de social mídia criada: ${fields.name} (${fields.clientName})`);
    revalidatePath("/social-midia");
    return { id };
  } catch (e) { return { error: (e as Error).message }; }
}

export async function updateSocialCampaign(id: string, fd: FormData) {
  const user = await requirePermission(PERM);
  const fields = await campaignFields(fd);
  await db.update(t.socialCampaigns).set(fields).where(eq(t.socialCampaigns.id, id));
  await audit(user.id, "update", "social_campaign", id, `Campanha de social mídia atualizada: ${fields.name}`);
  revalidatePath(`/social-midia/${id}`);
}

/** salva uma semana; se o texto ou o link mudou, a semana volta para o cliente aprovar de novo */
export async function saveSocialItem(itemId: string, fd: FormData) {
  const user = await requirePermission(PERM);
  const [item] = await db.select().from(t.socialItems).where(eq(t.socialItems.id, itemId));
  if (!item) throw new Error("Semana não encontrada.");
  const content = str(fd, "content", CONTENT_MAX) || null;
  const title = str(fd, "title", TITLE_MAX) || null;
  const kind = asKind(fd.get("kind"));
  const rawDrive = str(fd, "driveUrl", 2000);
  const entrega = item.stage === "ENTREGA";
  const driveUrl = entrega ? cleanUrl(rawDrive) : null;
  if (entrega && rawDrive && !driveUrl) throw new Error("O link do Drive não parece válido.");
  const caption = entrega ? str(fd, "caption", CAPTION_MAX) || null : null;
  const media = entrega ? cleanMedia(fd.get("media")) : [];
  const changed = (content ?? "") !== (item.content ?? "") || (driveUrl ?? "") !== (item.driveUrl ?? "")
    || (caption ?? "") !== (item.caption ?? "") || (title ?? "") !== (item.title ?? "")
    || JSON.stringify(media.map((m) => m.path)) !== JSON.stringify((item.media ?? []).map((m) => m.path));
  await db.update(t.socialItems).set({
    content, driveUrl, caption, media, title, kind,
    ...(changed && item.decision !== "PENDENTE" ? { decision: "PENDENTE", previousComment: item.comment ?? item.previousComment, comment: null, decidedAt: null } : {}),
  }).where(eq(t.socialItems.id, itemId));
  await audit(user.id, "update", "social_item", itemId, `Semana ${item.week} (${item.stage === "ROTEIRO" ? "roteiro" : "entrega"}) atualizada`);
  revalidatePath(`/social-midia/${item.campaignId}`);
}

/** marca a etapa como enviada ao cliente (quando a equipe copia a mensagem para o WhatsApp) */
export async function markSocialSent(id: string, stage: Stage) {
  await requirePermission(PERM);
  const col = stage === "ENTREGA" ? t.socialCampaigns.deliverySentAt : t.socialCampaigns.scriptSentAt;
  await db.update(t.socialCampaigns).set(stage === "ENTREGA" ? { deliverySentAt: new Date() } : { scriptSentAt: new Date() }).where(and(eq(t.socialCampaigns.id, id), isNull(col)));
  revalidatePath(`/social-midia/${id}`);
}

export async function deleteSocialCampaign(id: string) {
  const user = await requirePermission(PERM);
  const [c] = await db.delete(t.socialCampaigns).where(eq(t.socialCampaigns.id, id)).returning();
  await db.delete(t.notifications).where(like(t.notifications.id, `soc-${id}-%`));
  if (c) await audit(user.id, "delete", "social_campaign", id, `Campanha de social mídia excluída: ${c.name} (${c.clientName})`);
  revalidatePath("/social-midia");
}

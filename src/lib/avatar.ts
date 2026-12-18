/* Foto de perfil dos usuários do CRM.
   O arquivo vai para o Vercel Blob (privado quando o store é privado; senão público com nome aleatório) e o navegador
   sempre abre pela rota /api/avatar/[id], que exige login. users.avatar_url guarda essa rota com ?v= para renovar o cache. */
import "server-only";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { getSetting } from "@/lib/bootstrap";
import { setSetting } from "@/lib/chat/settings-store";
import { readChatFile, storeChatFile, type Stored } from "@/lib/chat/storage";

const KEY = (userId: string) => `avatar:${userId}`;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_MAX = 2 * 1024 * 1024;

export async function setAvatar(userId: string, data: Buffer, mimeType: string) {
  if (!AVATAR_TYPES.includes(mimeType as (typeof AVATAR_TYPES)[number])) throw new Error("Envie uma imagem JPG, PNG ou WebP.");
  if (data.length > AVATAR_MAX) throw new Error("Imagem muito grande (máx. 2 MB).");
  const stored = await storeChatFile(data, `avatar-${userId}.${mimeType.split("/")[1]}`, mimeType);
  await setSetting(KEY(userId), { ...stored, mimeType });
  const url = `/api/avatar/${userId}?v=${Date.now().toString(36)}`;
  await db.update(t.users).set({ avatarUrl: url }).where(eq(t.users.id, userId));
  return url;
}

export async function removeAvatar(userId: string) {
  await setSetting(KEY(userId), null);
  await db.update(t.users).set({ avatarUrl: null }).where(eq(t.users.id, userId));
}

export async function readAvatar(userId: string): Promise<{ data: Buffer; mimeType: string } | null> {
  const s = await getSetting<(Stored & { mimeType: string }) | null>(KEY(userId), null);
  if (!s?.storageUrl) return null;
  return { data: await readChatFile(s), mimeType: s.mimeType || "image/jpeg" };
}

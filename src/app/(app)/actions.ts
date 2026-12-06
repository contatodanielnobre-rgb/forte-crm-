"use server";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { getSession } from "@/lib/auth";
import { markAllRead } from "@/lib/notify";

export async function setThemeAction(theme: string) {
  const s = await getSession();
  if (!s || !["light", "dark", "system"].includes(theme)) return;
  await db.update(t.users).set({ theme }).where(eq(t.users.id, s.id));
}
export async function markNotificationsRead() {
  const s = await getSession();
  if (s) await markAllRead(s.id);
}

/** Salva as preferências de "Personalizar" do usuário logado (vale só para ele). */
export async function saveUiPrefsAction(raw: unknown) {
  const s = await getSession();
  if (!s) return;
  const { normalizePrefs } = await import("@/lib/ui-prefs");
  const value = normalizePrefs(raw);
  await db.insert(t.settings).values({ key: `ui:${s.id}`, value }).onConflictDoUpdate({ target: t.settings.key, set: { value } });
}

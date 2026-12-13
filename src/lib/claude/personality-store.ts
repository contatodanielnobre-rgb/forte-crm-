import "server-only";
import { db, t } from "@/db";
import { getSetting } from "@/lib/bootstrap";
import { normalizePersonality, personalityPrompt, type ClaudePersonality } from "./personality";

export const PERSONALITY_KEY = "claude_personality";

export async function getClaudePersonality(): Promise<ClaudePersonality> {
  return normalizePersonality(await getSetting<unknown>(PERSONALITY_KEY, null));
}

export async function saveClaudePersonality(raw: Record<string, unknown>, by: string) {
  const value = { ...normalizePersonality(raw), updatedAt: new Date().toISOString(), updatedBy: by };
  await db.insert(t.settings).values({ key: PERSONALITY_KEY, value }).onConflictDoUpdate({ target: t.settings.key, set: { value } });
  return value;
}

/** Instrução de sistema pronta para os agentes. Nunca lança erro: sem banco, usa o padrão. */
export async function claudeSystemPrompt(opts: { identity?: boolean } = {}) {
  try { return personalityPrompt(await getClaudePersonality(), opts); } catch { return personalityPrompt(normalizePersonality(null), opts); }
}

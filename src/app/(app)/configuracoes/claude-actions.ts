"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fd as toObj } from "@/lib/zod";
import { saveClaudePersonality } from "@/lib/claude/personality-store";
import { DEFAULT_PERSONALITY } from "@/lib/claude/personality";
import { backupProjectsToDrive, saveDriveBackupSettings } from "@/lib/google/drive";

export async function savePersonalityAction(fd: FormData) {
  const user = await requirePermission("settings.manage");
  await saveClaudePersonality(toObj(fd), user.name);
  await audit(user.id, "update", "settings", "claude_personality", "Personalidade do Claude atualizada");
  revalidatePath("/configuracoes");
}

export async function resetPersonalityAction() {
  const user = await requirePermission("settings.manage");
  await saveClaudePersonality({ ...DEFAULT_PERSONALITY }, user.name);
  await audit(user.id, "update", "settings", "claude_personality", "Personalidade do Claude restaurada para o padrão");
  revalidatePath("/configuracoes");
}

export async function saveDriveBackupAction(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const enabled = fd.get("enabled") === "on";
  // a conta Google usada no backup automático é a de quem ligou
  await saveDriveBackupSettings({ enabled, ...(enabled ? { userId: user.id } : {}) });
  await audit(user.id, "update", "settings", "drive_backup", `Backup diário no Google Drive ${enabled ? "ligado" : "desligado"}`);
  revalidatePath("/configuracoes");
}

export async function runDriveBackupNowAction() {
  const user = await requirePermission("settings.manage");
  const r = await backupProjectsToDrive({ userId: user.id });
  await audit(user.id, "update", "settings", "drive_backup", `Backup de ${r.projects} projeto(s) no Google Drive`);
  revalidatePath("/configuracoes");
  return r.folderUrl;
}

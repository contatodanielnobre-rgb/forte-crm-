"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { disconnectPaper, setFileRef } from "@/lib/paper/client";

export async function disconnectPaperAction() {
  const user = await requirePermission("settings.manage");
  await disconnectPaper();
  await audit(user.id, "update", "settings", "paper", "Paper (paper.design) desconectado");
  revalidatePath("/configuracoes");
}

export async function savePaperFile(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const ref = String(fd.get("fileRef") ?? "").trim().slice(0, 500);
  await setFileRef(ref || null);
  await audit(user.id, "update", "settings", "paper", ref ? "Arquivo padrão do Paper definido" : "Arquivo padrão do Paper removido");
  revalidatePath("/configuracoes");
}

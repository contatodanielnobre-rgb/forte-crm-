"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createId } from "@/lib/id";
import { getPhantomSettings, savePhantomSettings, listAgents, syncNow } from "@/lib/phantombuster/client";

export async function savePhantomConfig(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const apiKey = String(fd.get("apiKey") ?? "").trim();
  const patch: Parameters<typeof savePhantomSettings>[0] = {
    destination: fd.get("destination") === "pipeline" ? "pipeline" : "prospeccao",
    ownerId: String(fd.get("ownerId") ?? "") || user.id,
    segment: String(fd.get("segment") ?? "").trim().slice(0, 80) || "Prospecção ativa",
  };
  if (apiKey) {
    await listAgents(apiKey); // valida a chave antes de guardar (lança erro legível se for recusada)
    patch.apiKey = apiKey;
  }
  await savePhantomSettings(patch);
  await audit(user.id, "update", "settings", "phantombuster", apiKey ? "Phantombuster conectado / chave atualizada" : "Configuração do Phantombuster salva");
  revalidatePath("/configuracoes");
}

export async function savePhantomAgents(fd: FormData) {
  await requirePermission("settings.manage");
  await savePhantomSettings({ agentIds: fd.getAll("agent").map(String).filter(Boolean).slice(0, 50) });
  revalidatePath("/configuracoes");
}

export async function syncPhantomNow() {
  const user = await requirePermission("settings.manage");
  const r = await syncNow();
  await audit(user.id, "create", "prospects", "phantombuster", `Sincronização Phantombuster: ${r.created} novos, ${r.updated} atualizados, ${r.skipped} ignorados`);
  revalidatePath("/configuracoes"); revalidatePath("/prospeccao"); revalidatePath("/pipeline");
}

export async function rotatePhantomSecret() {
  const user = await requirePermission("settings.manage");
  await savePhantomSettings({ webhookSecret: createId(32) });
  await audit(user.id, "update", "settings", "phantombuster", "Chave do webhook do Phantombuster trocada");
  revalidatePath("/configuracoes");
}

export async function disconnectPhantom() {
  const user = await requirePermission("settings.manage");
  const cfg = await getPhantomSettings();
  await savePhantomSettings({ apiKey: null, agentIds: [], webhookSecret: createId(32) });
  await audit(user.id, "update", "settings", "phantombuster", `Phantombuster desconectado (${cfg.agentIds.length} Phantoms)`);
  revalidatePath("/configuracoes");
}

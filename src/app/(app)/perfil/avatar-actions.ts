"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { removeAvatar, setAvatar } from "@/lib/avatar";

type Result = { ok: true } | { ok: false; error: string };

/** Troca a foto do próprio perfil. O navegador já envia a imagem recortada e reduzida (512×512). */
export async function uploadAvatar(fd: FormData): Promise<Result> {
  const user = await requireUser();
  const file = fd.get("avatar");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Escolha uma imagem." };
  try {
    await setAvatar(user.id, Buffer.from(await file.arrayBuffer()), file.type);
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Não foi possível salvar a foto." };
  }
  await audit(user.id, "update", "user", user.id, "Foto de perfil atualizada");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteAvatar(): Promise<Result> {
  const user = await requireUser();
  await removeAvatar(user.id);
  await audit(user.id, "update", "user", user.id, "Foto de perfil removida");
  revalidatePath("/", "layout");
  return { ok: true };
}

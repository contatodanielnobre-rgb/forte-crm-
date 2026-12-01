"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { backfillUser, disconnectAccount } from "@/lib/google/calendar";

export async function disconnectGoogle() {
  const user = await requireUser();
  await disconnectAccount(user.id);
  await audit(user.id, "update", "user", user.id, "Google Agenda desconectado");
  revalidatePath("/perfil");
}

export async function resyncGoogle() {
  const user = await requireUser();
  const n = await backfillUser(user.id);
  revalidatePath("/perfil"); revalidatePath("/agenda");
  return n;
}

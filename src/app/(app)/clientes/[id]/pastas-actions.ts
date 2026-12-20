"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { deleteProjectDoc, saveProjectDoc } from "@/lib/projects/docs";
import { FOLDER_BY_KEY, isFolderKey } from "@/lib/projects/structure";
import { backupProjectsToDrive } from "@/lib/google/drive";
import { assertClientAccess } from "../actions";

async function editor(clientId: string) {
  const r = await assertClientAccess(clientId, "clients.view");
  if (!can(r.user.role, "clients.manage") && !can(r.user.role, "journey.manage")) throw new Error("Você não pode editar as pastas deste projeto.");
  return r;
}
const reval = (id: string) => revalidatePath(`/clientes/${id}`);

export async function saveProjectDocAction(clientId: string, folder: string, name: string, fd: FormData) {
  const { user, client } = await editor(clientId);
  if (!isFolderKey(folder)) throw new Error("Pasta inválida.");
  const doc = await saveProjectDoc(db as never, { clientId, folder, name, content: String(fd.get("content") ?? ""), userId: user.id, userName: user.name });
  await audit(user.id, "update", "client", clientId, `Pasta ${FOLDER_BY_KEY[folder].dir}/${doc.name} de ${client.name} salva (v${doc.version})`);
  reval(clientId);
}

export async function createProjectDocAction(clientId: string, fd: FormData) {
  const { user, client } = await editor(clientId);
  const folder = String(fd.get("folder") ?? "");
  const name = String(fd.get("name") ?? "").trim();
  if (!isFolderKey(folder)) throw new Error("Escolha a pasta.");
  if (!name) throw new Error("Informe o nome do arquivo.");
  const doc = await saveProjectDoc(db as never, { clientId, folder, name, content: String(fd.get("content") ?? `# ${name.replace(/\.md$/i, "")}\n`), userId: user.id, userName: user.name });
  await audit(user.id, "create", "client", clientId, `Arquivo ${FOLDER_BY_KEY[folder].dir}/${doc.name} criado em ${client.name}`);
  reval(clientId);
}

export async function deleteProjectDocAction(clientId: string, folder: string, name: string) {
  const { user, client } = await editor(clientId);
  if (!isFolderKey(folder)) throw new Error("Pasta inválida.");
  await deleteProjectDoc(db as never, { clientId, folder, name, userName: user.name });
  await audit(user.id, "delete", "client", clientId, `Arquivo ${FOLDER_BY_KEY[folder].dir}/${name} excluído de ${client.name}`);
  reval(clientId);
}

export async function backupClientToDriveAction(clientId: string) {
  const { user, client } = await editor(clientId);
  const r = await backupProjectsToDrive({ userId: user.id, clientIds: [clientId] });
  await audit(user.id, "update", "client", clientId, `Backup das pastas de ${client.name} no Google Drive (${r.created} criados, ${r.updated} atualizados)`);
  reval(clientId);
  return r.folderUrl;
}

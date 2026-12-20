import Link from "next/link";
import { FileText, Folder, Plus, Trash2, Cloud } from "lucide-react";
import { db } from "@/db";
import { Field, SubmitButton, Badge } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/action-form";
import { ModalButton, CloseOnDone } from "@/components/modal-button";
import { LocalFolderButton } from "@/components/projects/local-folder";
import { ensureProjectStructure, HISTORY, README } from "@/lib/projects/docs";
import { PROJECT_FOLDERS, DEFAULT_LOCAL_ROOT, isFolderKey, projectDirName, type ProjectFolderKey } from "@/lib/projects/structure";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { saveProjectDocAction, createProjectDocAction, deleteProjectDocAction } from "./pastas-actions";
import { DriveBackupButton } from "./drive-backup-button";

/** Aba "Pastas": as 8 subpastas .MD do projeto, editáveis, com gravação na pasta local e backup no Google Drive. */
export async function TabPastas({ client, canEdit, pasta, arquivo }: { client: { id: string; name: string }; canEdit: boolean; pasta?: string; arquivo?: string }) {
  const docs = await ensureProjectStructure(db as never, client.id);
  const folder: ProjectFolderKey = pasta && isFolderKey(pasta) ? pasta : "dossie";
  const inFolder = docs.filter((d) => d.folder === folder);
  const doc = inFolder.find((d) => d.name === (arquivo || README)) ?? inFolder[0];
  const meta = PROJECT_FOLDERS.find((f) => f.key === folder)!;
  const base = `/clientes/${client.id}?aba=pastas`;
  const readOnly = !canEdit || (folder === "versionamento" && doc?.name === HISTORY);

  return (
    <div className="space-y-4">
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p className="font-medium">Pastas do projeto</p>
          <p className="text-muted text-xs">Na pasta local: <code>{DEFAULT_LOCAL_ROOT}\{projectDirName(client)}\</code> · além destes arquivos, vão juntos <code>CLAUDE.md</code>, <code>dossiê/dados-do-crm.md</code> e <code>agenda/compromissos.md</code>, gerados com os dados do CRM.</p>
        </div>
        {canEdit && <div className="flex flex-wrap items-center gap-2"><LocalFolderButton cliente={client.id} /><DriveBackupButton clientId={client.id} /></div>}
      </div>

      <div className="grid lg:grid-cols-[260px_1fr] gap-4">
        <nav className="card p-2 h-fit space-y-0.5">
          {PROJECT_FOLDERS.map((f) => {
            const files = docs.filter((d) => d.folder === f.key);
            const active = f.key === folder;
            return (
              <div key={f.key}>
                <Link href={`${base}&pasta=${f.key}`} className={cn("flex items-center gap-2 px-3 py-2 rounded-xl text-sm", active ? "bg-brand/10 text-brand font-medium" : "text-muted hover:text-fg hover:bg-surface-2")}><Folder size={15} />{f.dir}<span className="ml-auto text-xs">{files.length}</span></Link>
                {active && files.map((x) => <Link key={x.id} href={`${base}&pasta=${f.key}&arquivo=${encodeURIComponent(x.name)}`} className={cn("flex items-center gap-2 pl-8 pr-3 py-1.5 rounded-lg text-xs", x.id === doc?.id ? "text-fg font-medium" : "text-muted hover:text-fg")}><FileText size={13} />{x.name}</Link>)}
              </div>
            );
          })}
          {canEdit && <div className="pt-2 px-1"><ModalButton label="Novo arquivo" title="Novo arquivo .md" className="btn-ghost btn-sm w-full" icon={<Plus size={14} />} size="sm">
            <CloseOnDone action={createProjectDocAction.bind(null, client.id)} success="Arquivo criado." className="space-y-3">
              <Field label="Pasta"><select name="folder" className="input" defaultValue={folder}>{PROJECT_FOLDERS.map((f) => <option key={f.key} value={f.key}>{f.dir}</option>)}</select></Field>
              <Field label="Nome do arquivo" hint="Ex.: roteiro-janeiro.md"><input name="name" className="input" required /></Field>
              <div className="flex justify-end"><SubmitButton>Criar</SubmitButton></div>
            </CloseOnDone>
          </ModalButton></div>}
        </nav>

        <div className="card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{meta.dir}/{doc?.name}</p>
            {doc && <Badge>v{doc.version}</Badge>}
            {doc && <span className="text-xs text-muted">atualizado em {fmtDate(doc.updatedAt)}</span>}
            {canEdit && doc && doc.name !== README && !(folder === "versionamento" && doc.name === HISTORY) && <span className="ml-auto"><ActionButton className="btn-ghost btn-sm text-red-600" confirm={`Excluir ${doc.name}?`} success="Arquivo excluído." action={deleteProjectDocAction.bind(null, client.id, folder, doc.name)}><Trash2 size={14} /></ActionButton></span>}
          </div>
          <p className="text-xs text-muted">{meta.description}{folder === "versionamento" ? " O historico.md é preenchido sozinho a cada alteração." : ""}</p>
          {doc && (readOnly
            ? <pre className="whitespace-pre-wrap text-sm font-mono bg-surface-2 rounded-xl p-3 max-h-[60vh] overflow-auto">{doc.content}</pre>
            : <ActionForm key={`${doc.id}-${doc.version}`} action={saveProjectDocAction.bind(null, client.id, folder, doc.name)} success="Arquivo salvo." className="space-y-3">
                <textarea name="content" rows={26} className="input h-auto font-mono text-sm leading-relaxed" defaultValue={doc.content} spellCheck={false} />
                <div className="flex justify-end"><SubmitButton>Salvar</SubmitButton></div>
              </ActionForm>)}
          <p className="text-xs text-muted flex items-center gap-1"><Cloud size={12} />O backup no Google Drive envia todas as pastas do projeto, sem duplicar arquivos.</p>
        </div>
      </div>
    </div>
  );
}

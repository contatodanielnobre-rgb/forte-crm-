-- Pastas .MD por projeto (cliente): 8 subpastas padrão, cada uma com documentos editáveis no CRM.
-- Gravadas na pasta local (C:\Cloudcode\Forte Company\<cliente>\...) e no backup do Google Drive.
CREATE TABLE IF NOT EXISTS "project_docs" (
  "id" text PRIMARY KEY,
  "client_id" text NOT NULL REFERENCES "clients"("id") ON DELETE CASCADE,
  "folder" text NOT NULL,
  "name" text NOT NULL DEFAULT 'README.md',
  "content" text NOT NULL DEFAULT '',
  "version" integer NOT NULL DEFAULT 1,
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "project_docs_client_folder_name_uq" ON "project_docs" ("client_id", "folder", "name");

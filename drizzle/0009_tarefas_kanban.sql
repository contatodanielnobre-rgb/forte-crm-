-- Adiciona campos para o Organizador de Tarefas (Kanban)
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "category" text DEFAULT 'geral' NOT NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "position" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tasks_status_idx" ON "tasks" ("status");

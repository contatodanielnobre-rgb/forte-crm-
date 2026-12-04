-- Enum para status do prospect
DO $$ BEGIN
  CREATE TYPE "prospect_status" AS ENUM ('ENCONTRADA', 'ABORDADA', 'INTERESSADA', 'CONVERTIDA');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

-- Tabela de prospects
CREATE TABLE IF NOT EXISTS "prospects" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "segment" text NOT NULL DEFAULT 'geral',
  "city" text,
  "phone" text,
  "has_website" boolean NOT NULL DEFAULT false,
  "status" "prospect_status" NOT NULL DEFAULT 'ENCONTRADA',
  "notes" text,
  "converted_lead_id" text REFERENCES "leads"("id") ON DELETE SET NULL,
  "owner_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "prospects_status_idx" ON "prospects" ("status");
CREATE INDEX IF NOT EXISTS "prospects_owner_idx" ON "prospects" ("owner_id");

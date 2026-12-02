-- Cliente Social Mídia: roteiros (etapa 1) e entregas no Drive (etapa 2) aprovados pelo cliente por link.
-- Fica fora da pasta drizzle/ de propósito, para não disputar a numeração com outras migrações em andamento.
CREATE TABLE IF NOT EXISTS "social_campaigns" (
  "id" text PRIMARY KEY NOT NULL,
  "token" text NOT NULL UNIQUE,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "client_name" text NOT NULL,
  "name" text NOT NULL,
  "responsible_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "script_sent_at" timestamp with time zone,
  "delivery_sent_at" timestamp with time zone,
  "viewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "social_campaigns_client_idx" ON "social_campaigns" ("client_id", "created_at");

CREATE TABLE IF NOT EXISTS "social_items" (
  "id" text PRIMARY KEY NOT NULL,
  "campaign_id" text NOT NULL REFERENCES "social_campaigns"("id") ON DELETE CASCADE,
  "stage" text NOT NULL,
  "week" integer NOT NULL,
  "content" text,
  "drive_url" text,
  "decision" text DEFAULT 'PENDENTE' NOT NULL,
  "comment" text,
  "previous_comment" text,
  "decided_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "social_items_week_idx" ON "social_items" ("campaign_id", "stage", "week");

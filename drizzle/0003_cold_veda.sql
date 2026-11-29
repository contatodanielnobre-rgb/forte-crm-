CREATE TABLE "approval_slides" (
	"id" text PRIMARY KEY NOT NULL,
	"approval_id" text NOT NULL,
	"carousel" integer DEFAULT 1 NOT NULL,
	"carousel_title" text,
	"position" integer NOT NULL,
	"path" text NOT NULL,
	"width" integer,
	"height" integer,
	"source_image_id" text,
	"decision" text DEFAULT 'PENDENTE' NOT NULL,
	"comment" text,
	"previous_comment" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"client_id" text,
	"client_name" text NOT NULL,
	"client_phone" text,
	"message" text,
	"status" text DEFAULT 'AGUARDANDO' NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"viewed_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approvals_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "approval_slides" ADD CONSTRAINT "approval_slides_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approval_slides_approval_idx" ON "approval_slides" USING btree ("approval_id","carousel","position");--> statement-breakpoint
CREATE INDEX "approvals_status_idx" ON "approvals" USING btree ("status","created_at");--> statement-breakpoint
-- Sem políticas: a chave pública não lê nem grava (o CRM conecta como dono do banco).
ALTER TABLE "approvals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "approval_slides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Gaveta privada das imagens enviadas para aprovação (só o servidor do CRM acessa). Ignorada fora do Supabase.
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('aprovacoes', 'aprovacoes', false, 20971520, ARRAY['image/png','image/jpeg','image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

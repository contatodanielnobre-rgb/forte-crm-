CREATE TABLE "approval_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"approval_id" text NOT NULL,
	"slide_id" text NOT NULL,
	"round" integer NOT NULL,
	"status" text DEFAULT 'FILA' NOT NULL,
	"request" text NOT NULL,
	"extra" text,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"plan" jsonb,
	"qa" jsonb,
	"before_path" text NOT NULL,
	"result_path" text,
	"result_width" integer,
	"result_height" integer,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(10, 4) DEFAULT '0' NOT NULL,
	"error" text,
	"callback" text,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "approval_slide_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"approval_id" text NOT NULL,
	"slide_id" text NOT NULL,
	"path" text NOT NULL,
	"kind" text DEFAULT 'IMAGEM' NOT NULL,
	"width" integer,
	"height" integer,
	"round" integer NOT NULL,
	"request" text,
	"replaced_by" text DEFAULT 'EQUIPE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "approval_slides" ADD COLUMN "changed_round" integer;--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "studio" jsonb;--> statement-breakpoint
ALTER TABLE "approval_revisions" ADD CONSTRAINT "approval_revisions_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_revisions" ADD CONSTRAINT "approval_revisions_slide_id_approval_slides_id_fk" FOREIGN KEY ("slide_id") REFERENCES "public"."approval_slides"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_slide_versions" ADD CONSTRAINT "approval_slide_versions_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_slide_versions" ADD CONSTRAINT "approval_slide_versions_slide_id_approval_slides_id_fk" FOREIGN KEY ("slide_id") REFERENCES "public"."approval_slides"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approval_revisions_idx" ON "approval_revisions" USING btree ("approval_id","created_at");--> statement-breakpoint
CREATE INDEX "approval_revisions_status_idx" ON "approval_revisions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "approval_versions_idx" ON "approval_slide_versions" USING btree ("approval_id","created_at");--> statement-breakpoint
ALTER TABLE "approval_slide_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "approval_revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- "Estúdio" de cada carrossel do Criador (sistema visual e direção de arte). Só o servidor lê: tem o treino da agência.
DO $$ BEGIN
  IF to_regclass('public.studio_generations') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS public.studio_art (
      generation_id uuid PRIMARY KEY REFERENCES public.studio_generations(id) ON DELETE CASCADE,
      data jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE public.studio_art ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.studio_art FROM anon, authenticated;
  END IF;
END $$;

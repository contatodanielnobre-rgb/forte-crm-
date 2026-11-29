ALTER TABLE "approval_slides" ADD COLUMN "kind" text DEFAULT 'IMAGEM' NOT NULL;--> statement-breakpoint
CREATE INDEX "approvals_client_idx" ON "approvals" USING btree ("client_id","created_at");--> statement-breakpoint
-- A gaveta das aprovações passa a aceitar vídeos (MP4, MOV, WEBM) de até 100 MB. Ignorado fora do Supabase.
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets SET file_size_limit = 104857600,
      allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp','video/mp4','video/quicktime','video/webm']
    WHERE id = 'aprovacoes';
  END IF;
END $$;

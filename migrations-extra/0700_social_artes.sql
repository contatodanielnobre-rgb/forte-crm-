-- Cliente Social Mídia no padrão da página de aprovação da RotaXpress:
-- artes (imagens/vídeos) e legenda sugerida em cada semana da entrega, aviso da campanha para o cliente
-- e quem registrou a última avaliação pelo link.
ALTER TABLE "social_items" ADD COLUMN IF NOT EXISTS "media" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "social_items" ADD COLUMN IF NOT EXISTS "caption" text;
ALTER TABLE "social_items" ADD COLUMN IF NOT EXISTS "title" text;
-- tipo do conteúdo: REELS | CARROSSEL | POST
ALTER TABLE "social_items" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'POST' NOT NULL;
ALTER TABLE "social_campaigns" ADD COLUMN IF NOT EXISTS "notice" text;
ALTER TABLE "social_campaigns" ADD COLUMN IF NOT EXISTS "reviewer_name" text;
ALTER TABLE "social_campaigns" ADD COLUMN IF NOT EXISTS "reviewer_contact" text;
ALTER TABLE "social_campaigns" ADD COLUMN IF NOT EXISTS "reviewed_at" timestamp with time zone;

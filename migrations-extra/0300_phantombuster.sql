-- Integração Phantombuster: prospects importados guardam de onde vieram e o perfil de origem,
-- para não duplicar quando o mesmo resultado chega de novo (webhook + sincronização manual).
ALTER TABLE "prospects" ADD COLUMN IF NOT EXISTS "source" text;
ALTER TABLE "prospects" ADD COLUMN IF NOT EXISTS "external_id" text;
ALTER TABLE "prospects" ADD COLUMN IF NOT EXISTS "profile_url" text;
ALTER TABLE "prospects" ADD COLUMN IF NOT EXISTS "email" text;
ALTER TABLE "prospects" ADD COLUMN IF NOT EXISTS "website" text;
CREATE UNIQUE INDEX IF NOT EXISTS "prospects_source_external_uidx" ON "prospects" ("source", "external_id") WHERE "external_id" IS NOT NULL;

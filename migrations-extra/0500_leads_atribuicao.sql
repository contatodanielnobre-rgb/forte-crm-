-- Tráfego Pago + CRM: de qual anúncio cada lead veio (atribuição).
-- Preenchido pela Entrada de leads (/api/leads/entrada) a partir de UTMs, fbclid/gclid e dos IDs que o Meta Lead Ads envia.
-- Colunas opcionais: leads antigos ficam em branco e não entram nos números de tráfego.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "utm_source" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "utm_medium" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "utm_campaign" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "utm_content" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "utm_term" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "ad_platform" text;      -- meta | google | tiktok | linkedin
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "ad_campaign_id" text;   -- ID da campanha na plataforma
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "ad_adset_id" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "ad_id" text;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "click_id" text;         -- fbclid / gclid / ttclid
CREATE INDEX IF NOT EXISTS "leads_ad_campaign_idx" ON "leads" ("ad_campaign_id") WHERE "ad_campaign_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "leads_utm_campaign_idx" ON "leads" (lower("utm_campaign")) WHERE "utm_campaign" IS NOT NULL;

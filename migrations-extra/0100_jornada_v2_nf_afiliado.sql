-- Jornada v2: novas etapas (boas-vindas, briefing, implementação) e nota fiscal no saque do afiliado.
ALTER TYPE "journey_key" ADD VALUE IF NOT EXISTS 'BOAS_VINDAS';
ALTER TYPE "journey_key" ADD VALUE IF NOT EXISTS 'BRIEFING';
ALTER TYPE "journey_key" ADD VALUE IF NOT EXISTS 'IMPLEMENTACAO';
ALTER TABLE "affiliate_withdrawals" ADD COLUMN IF NOT EXISTS "invoice_url" text;
ALTER TABLE "affiliate_withdrawals" ADD COLUMN IF NOT EXISTS "invoice_name" text;

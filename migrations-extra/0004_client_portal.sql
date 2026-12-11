-- Portal do cliente: link secreto único por cliente (src/lib/portal.ts, página /portal/[token]).
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "portal_token" text;
CREATE UNIQUE INDEX IF NOT EXISTS "clients_portal_token_idx" ON "clients" ("portal_token");

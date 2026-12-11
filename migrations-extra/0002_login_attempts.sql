-- Trava contra adivinhação de senha (src/lib/login-guard.ts).
CREATE TABLE IF NOT EXISTS "login_attempts" (
  "key" text PRIMARY KEY NOT NULL,
  "count" integer NOT NULL DEFAULT 0,
  "first_at" timestamptz NOT NULL DEFAULT now()
);

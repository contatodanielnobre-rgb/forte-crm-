-- Avisos de renovação de contrato já enviados (src/lib/services/renewals.ts): um por contrato, etapa e data de fim.
CREATE TABLE IF NOT EXISTS "renewal_alerts" (
  "contract_id" text NOT NULL,
  "stage" text NOT NULL,
  "end_date" date NOT NULL,
  "sent_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("contract_id", "stage", "end_date")
);

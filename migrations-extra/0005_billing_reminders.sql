-- Lembretes de cobrança já enviados (src/lib/services/billing.ts): um por parcela e etapa.
CREATE TABLE IF NOT EXISTS "billing_reminders" (
  "installment_id" text NOT NULL,
  "stage" text NOT NULL,
  "channel" text NOT NULL,
  "sent_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("installment_id", "stage")
);

-- Página pública /agendar: reuniões marcadas pelo próprio contato (sem login).
-- Cada agendamento também vira um lead no Pipeline e um compromisso na Agenda do anfitrião (que sincroniza com o Google Agenda).
CREATE TABLE IF NOT EXISTS "agendamentos" (
  "id" text PRIMARY KEY,
  "nome" text NOT NULL,
  "whatsapp" text NOT NULL,
  "email" text NOT NULL,
  "motivo" text NOT NULL,
  "start_at" timestamptz NOT NULL,
  "duration_min" integer NOT NULL DEFAULT 30,
  "status" text NOT NULL DEFAULT 'CONFIRMADO', -- CONFIRMADO | CANCELADO
  "host_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "lead_id" text REFERENCES "leads"("id") ON DELETE SET NULL,
  "appointment_id" text REFERENCES "appointments"("id") ON DELETE SET NULL,
  "origem" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "agendamentos_start_idx" ON "agendamentos" ("start_at");
-- impede dois agendamentos confirmados no mesmo horário (corrida entre dois visitantes)
CREATE UNIQUE INDEX IF NOT EXISTS "agendamentos_horario_unico" ON "agendamentos" ("start_at") WHERE "status" = 'CONFIRMADO';

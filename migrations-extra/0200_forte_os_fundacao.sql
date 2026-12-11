-- FORTE COMPANY OS — Etapa 1: fundação (departamentos, agentes, demandas, histórico, execuções e aprovações de ações críticas).
-- Só ADICIONA estruturas. Nenhuma tabela ou coluna existente é apagada ou alterada.
-- Backup feito antes desta etapa: schema backup_20261211 no mesmo banco (cópia das 52 tabelas do CRM em 11/12/2026).

DO $$ BEGIN CREATE TYPE "os_request_status" AS ENUM ('NOVA', 'TRIAGEM', 'EM_EXECUCAO', 'AGUARDANDO_APROVACAO', 'CONCLUIDA', 'CANCELADA'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "os_agent_status" AS ENUM ('INATIVO', 'ATIVO', 'PAUSADO'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "os_run_status" AS ENUM ('PENDENTE', 'EXECUTANDO', 'SUCESSO', 'FALHA', 'CANCELADA'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "os_approval_status" AS ENUM ('PENDENTE', 'APROVADA', 'REJEITADA', 'EXPIRADA', 'EXECUTADA'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Departamentos
CREATE TABLE IF NOT EXISTS "os_departments" (
  "id" text PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "mission" text NOT NULL,
  "responsibilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "data_scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "head_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "order" integer NOT NULL DEFAULT 0,
  "active" boolean NOT NULL DEFAULT true,
  "catalog_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- Agentes (ficha completa; a IA só executa quando status = ATIVO)
CREATE TABLE IF NOT EXISTS "os_agents" (
  "id" text PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "name" text NOT NULL,
  "role_title" text NOT NULL,
  "department_id" text NOT NULL REFERENCES "os_departments"("id") ON DELETE RESTRICT,
  "objective" text NOT NULL,
  "responsibilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "instructions" text NOT NULL DEFAULT '',
  "tools" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "data_scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "limits" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "quality_criteria" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "kpis" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "delivery_format" text NOT NULL DEFAULT '',
  "protocol" text NOT NULL DEFAULT '',
  "model" text,
  "status" "os_agent_status" NOT NULL DEFAULT 'INATIVO',
  "daily_budget_usd" numeric(10, 2) NOT NULL DEFAULT 0,
  "catalog_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "os_agents_department_idx" ON "os_agents" ("department_id");

-- Demandas (pedidos do CEO ou de outra área)
CREATE TABLE IF NOT EXISTS "os_requests" (
  "id" text PRIMARY KEY,
  "title" text NOT NULL,
  "description" text,
  "kind" text NOT NULL DEFAULT 'geral',
  "priority" "ai_priority" NOT NULL DEFAULT 'MEDIA',
  "status" "os_request_status" NOT NULL DEFAULT 'NOVA',
  "requested_by_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "owner_department_id" text REFERENCES "os_departments"("id") ON DELETE SET NULL,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "lead_id" text REFERENCES "leads"("id") ON DELETE SET NULL,
  "due_at" timestamptz,
  "closed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "os_requests_status_idx" ON "os_requests" ("status");
CREATE INDEX IF NOT EXISTS "os_requests_client_idx" ON "os_requests" ("client_id");

-- Tarefas existentes ganham vínculo com demanda, departamento, agente, evidência e aprovação (colunas novas, opcionais)
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "request_id" text REFERENCES "os_requests"("id") ON DELETE SET NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "department_id" text REFERENCES "os_departments"("id") ON DELETE SET NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "agent_id" text REFERENCES "os_agents"("id") ON DELETE SET NULL;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "requires_evidence" boolean NOT NULL DEFAULT false;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "evidence" jsonb;
CREATE INDEX IF NOT EXISTS "tasks_request_idx" ON "tasks" ("request_id");
CREATE INDEX IF NOT EXISTS "tasks_department_idx" ON "tasks" ("department_id");

-- Dependências entre tarefas
CREATE TABLE IF NOT EXISTS "os_task_dependencies" (
  "task_id" text NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "depends_on_task_id" text NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("task_id", "depends_on_task_id"),
  CHECK ("task_id" <> "depends_on_task_id")
);

-- Histórico e comentários (demandas, tarefas, aprovações, execuções)
CREATE TABLE IF NOT EXISTS "os_events" (
  "id" text PRIMARY KEY,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "kind" text NOT NULL,
  "actor_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "actor_agent_id" text REFERENCES "os_agents"("id") ON DELETE SET NULL,
  "body" text,
  "data" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "os_events_entity_idx" ON "os_events" ("entity_type", "entity_id", "created_at");

-- Execuções de agente (cada chamada de IA vira um registro verificável, com custo)
CREATE TABLE IF NOT EXISTS "os_agent_runs" (
  "id" text PRIMARY KEY,
  "agent_id" text NOT NULL REFERENCES "os_agents"("id") ON DELETE RESTRICT,
  "request_id" text REFERENCES "os_requests"("id") ON DELETE SET NULL,
  "task_id" text REFERENCES "tasks"("id") ON DELETE SET NULL,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "trigger" text NOT NULL DEFAULT 'manual',
  "status" "os_run_status" NOT NULL DEFAULT 'PENDENTE',
  "attempt" integer NOT NULL DEFAULT 1,
  "max_attempts" integer NOT NULL DEFAULT 3,
  "input" jsonb,
  "output" jsonb,
  "error" text,
  "model" text,
  "input_tokens" integer NOT NULL DEFAULT 0,
  "output_tokens" integer NOT NULL DEFAULT 0,
  "cost_usd" numeric(12, 6) NOT NULL DEFAULT 0,
  "started_at" timestamptz,
  "finished_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "os_agent_runs_agent_idx" ON "os_agent_runs" ("agent_id", "created_at");
CREATE INDEX IF NOT EXISTS "os_agent_runs_status_idx" ON "os_agent_runs" ("status");

-- Aprovações de ações críticas (publicar, enviar ao cliente, gastar, contratar, apagar, assinar)
CREATE TABLE IF NOT EXISTS "os_action_approvals" (
  "id" text PRIMARY KEY,
  "action_type" text NOT NULL,
  "title" text NOT NULL,
  "summary" text,
  "payload" jsonb,
  "status" "os_approval_status" NOT NULL DEFAULT 'PENDENTE',
  "requested_by_agent_id" text REFERENCES "os_agents"("id") ON DELETE SET NULL,
  "requested_by_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "request_id" text REFERENCES "os_requests"("id") ON DELETE SET NULL,
  "task_id" text REFERENCES "tasks"("id") ON DELETE SET NULL,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "decided_by_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "decided_at" timestamptz,
  "decision_note" text,
  "executed_at" timestamptz,
  "expires_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "os_action_approvals_status_idx" ON "os_action_approvals" ("status", "created_at");

-- O CRM acessa pelo servidor; nada destas tabelas fica exposto à API pública do Supabase.
ALTER TABLE "os_departments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_agents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_task_dependencies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_agent_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "os_action_approvals" ENABLE ROW LEVEL SECURITY;

-- ESCRITÓRIO VIRTUAL v2: time real da Forte (humanos e agentes de IA), níveis de autonomia, fluxos entre departamentos e criativos.
-- Só ADICIONA estruturas. Nada existente é apagado. Os agentes são os mesmos registros de os_agents (reconfigurados pelo catálogo v2).

-- Agentes: tipo (humano ou IA), vínculo com o usuário do CRM, nível de autonomia, se aparece no escritório e metas
ALTER TABLE "os_agents" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'IA';               -- IA | HUMANO
ALTER TABLE "os_agents" ADD COLUMN IF NOT EXISTS "user_id" text REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "os_agents" ADD COLUMN IF NOT EXISTS "autonomy_level" integer NOT NULL DEFAULT 1;     -- 1 operacional · 2 executa com aprovação · 3 executiva (CEO)
ALTER TABLE "os_agents" ADD COLUMN IF NOT EXISTS "in_office" boolean NOT NULL DEFAULT true;       -- false = agente de reserva (fora do time atual)
ALTER TABLE "os_agents" ADD COLUMN IF NOT EXISTS "goals" jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $$ BEGIN ALTER TABLE "os_agents" ADD CONSTRAINT "os_agents_kind_chk" CHECK ("kind" IN ('IA', 'HUMANO')); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "os_agents" ADD CONSTRAINT "os_agents_autonomy_chk" CHECK ("autonomy_level" BETWEEN 1 AND 3); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Histórico: chave para não repetir o mesmo gatilho (ex.: "venda:<lead>" só dispara uma vez)
ALTER TABLE "os_events" ADD COLUMN IF NOT EXISTS "dedupe_key" text;
CREATE UNIQUE INDEX IF NOT EXISTS "os_events_dedupe_idx" ON "os_events" ("dedupe_key") WHERE "dedupe_key" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "os_events_created_idx" ON "os_events" ("created_at");
CREATE INDEX IF NOT EXISTS "tasks_agent_idx" ON "tasks" ("agent_id");

-- Tarefas registradas pelas rotinas do Claude ("Claude · <área>") passam a pertencer ao agente da área.
-- Funciona também para inserts feitos direto no banco (SQL), sem depender do código do app.
CREATE OR REPLACE FUNCTION "os_task_owner_from_category"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
  IF NEW.agent_id IS NULL AND NEW.category LIKE 'Claude ·%' THEN
    k := CASE trim(substr(NEW.category, length('Claude ·') + 1))
      WHEN 'Tráfego' THEN 'gestor_trafego'
      WHEN 'Prospecção' THEN 'sdr'
      WHEN 'Operações' THEN 'gestor_projetos'
      WHEN 'Social Media' THEN 'social_media'
      WHEN 'Financeiro' THEN 'financeiro'
      WHEN 'Agenda' THEN 'agendamento'
      WHEN 'Comercial' THEN 'closer'
      WHEN 'Clientes' THEN 'customer_success'
      ELSE NULL END;
    IF k IS NOT NULL THEN
      SELECT a.id, a.department_id INTO NEW.agent_id, NEW.department_id FROM os_agents a WHERE a.key = k;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS "tasks_owner_from_category" ON "tasks";
CREATE TRIGGER "tasks_owner_from_category" BEFORE INSERT OR UPDATE OF "category", "agent_id" ON "tasks"
  FOR EACH ROW EXECUTE FUNCTION "os_task_owner_from_category"();

-- Criativos de tráfego (Pedro Sobral acompanha; Aninha Lima produz). Métricas lançadas à mão ou importadas.
CREATE TABLE IF NOT EXISTS "ad_creatives" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "client_id" text REFERENCES "clients"("id") ON DELETE SET NULL,
  "platform" text NOT NULL DEFAULT 'Meta',
  "campaign" text,
  "ad_set" text,
  "objective" text,
  "format" text NOT NULL DEFAULT 'Vídeo',
  "published_at" date,
  "spend" numeric(14, 2) NOT NULL DEFAULT 0,
  "impressions" integer NOT NULL DEFAULT 0,
  "clicks" integer NOT NULL DEFAULT 0,
  "leads" integer NOT NULL DEFAULT 0,
  "conversions" integer NOT NULL DEFAULT 0,
  "revenue" numeric(14, 2) NOT NULL DEFAULT 0,
  "stage" text NOT NULL DEFAULT 'EM_TESTE',
  "test_result" text,
  "notes" text,
  "task_id" text REFERENCES "tasks"("id") ON DELETE SET NULL,
  "created_by_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN ALTER TABLE "ad_creatives" ADD CONSTRAINT "ad_creatives_stage_chk" CHECK ("stage" IN ('EM_TESTE', 'APROVADO', 'PRE_ESCALA', 'EM_ESCALA', 'PAUSADO', 'REPROVADO')); EXCEPTION WHEN duplicate_object THEN null; END $$;
CREATE INDEX IF NOT EXISTS "ad_creatives_client_idx" ON "ad_creatives" ("client_id");
CREATE INDEX IF NOT EXISTS "ad_creatives_stage_idx" ON "ad_creatives" ("stage");

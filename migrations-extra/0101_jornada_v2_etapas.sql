-- Jornada v2 (roda em transação separada da 0100, depois que os novos valores do enum já existem):
-- Grupo criado → Boas-vindas → Formulário → Briefing → Onboarding → Implementação → Reuniões semanais → Relatórios
INSERT INTO "journey_steps" ("id", "key", "order", "status", "recurring", "due_at", "client_id", "owner_id", "updated_at")
SELECT substr(md5(random()::text || c.id || k.key), 1, 20), k.key::journey_key, k.ord, 'PENDENTE', false,
       date_trunc('day', c.closed_at) + (k.days || ' days')::interval, c.id, c.owner_id, now()
FROM "clients" c
CROSS JOIN (VALUES ('BOAS_VINDAS', 2, 1), ('BRIEFING', 4, 5), ('IMPLEMENTACAO', 6, 14)) AS k(key, ord, days)
WHERE NOT EXISTS (SELECT 1 FROM "journey_steps" s WHERE s.client_id = c.id AND s.key::text = k.key);

-- "Contrato" sai da jornada (o contrato continua na aba Contrato do cliente)
DELETE FROM "journey_steps" WHERE "key" = 'CONTRATO';

UPDATE "journey_steps" SET "order" = CASE "key"::text
  WHEN 'GRUPO_CRIADO' THEN 1 WHEN 'BOAS_VINDAS' THEN 2 WHEN 'FORMULARIO' THEN 3 WHEN 'BRIEFING' THEN 4
  WHEN 'ONBOARDING' THEN 5 WHEN 'IMPLEMENTACAO' THEN 6 WHEN 'REUNIOES_SEMANAIS' THEN 7 WHEN 'RELATORIOS' THEN 8 ELSE "order" END;

UPDATE "settings" SET "value" = jsonb_set("value", '{stepDays}', '{"GRUPO_CRIADO":1,"BOAS_VINDAS":1,"FORMULARIO":3,"BRIEFING":5,"ONBOARDING":7,"IMPLEMENTACAO":14}'::jsonb)
WHERE "key" = 'journey';

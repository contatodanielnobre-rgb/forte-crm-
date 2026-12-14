-- Etapa "Contrato" volta para a jornada, logo depois de "Mensagem de boas-vindas":
-- Grupo criado → Boas-vindas → Contrato → Formulário → Briefing → Onboarding → Implementação → Reuniões semanais → Relatórios
-- O status vem da aba Contrato do cliente (ASSINADO → concluída, ENVIADO → em andamento).
INSERT INTO "journey_steps" ("id", "key", "order", "status", "recurring", "due_at", "completed_at", "client_id", "owner_id", "updated_at")
SELECT substr(md5(random()::text || c.id || 'CONTRATO'), 1, 20), 'CONTRATO'::journey_key, 3,
       (CASE k.status::text WHEN 'ASSINADO' THEN 'CONCLUIDO' WHEN 'ENVIADO' THEN 'EM_ANDAMENTO' ELSE 'PENDENTE' END)::step_status,
       false, date_trunc('day', c.closed_at) + interval '2 days',
       CASE WHEN k.status::text = 'ASSINADO' THEN coalesce(k.signed_at, now()) END,
       c.id, c.owner_id, now()
FROM "clients" c
LEFT JOIN "contracts" k ON k.client_id = c.id
WHERE EXISTS (SELECT 1 FROM "journey_steps" s WHERE s.client_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM "journey_steps" s WHERE s.client_id = c.id AND s.key::text = 'CONTRATO');

UPDATE "journey_steps" SET "order" = CASE "key"::text
  WHEN 'GRUPO_CRIADO' THEN 1 WHEN 'BOAS_VINDAS' THEN 2 WHEN 'CONTRATO' THEN 3 WHEN 'FORMULARIO' THEN 4 WHEN 'BRIEFING' THEN 5
  WHEN 'ONBOARDING' THEN 6 WHEN 'IMPLEMENTACAO' THEN 7 WHEN 'REUNIOES_SEMANAIS' THEN 8 WHEN 'RELATORIOS' THEN 9 ELSE "order" END;

UPDATE "settings" SET "value" = jsonb_set("value", '{stepDays,CONTRATO}', '2'::jsonb)
WHERE "key" = 'journey' AND NOT ("value" -> 'stepDays' ? 'CONTRATO');

-- Etapas "Contrato" e "Pagamento" entram na jornada, logo depois de "Mensagem de boas-vindas":
-- Grupo criado → Boas-vindas → Contrato → Pagamento → Formulário → Briefing → Onboarding → Implementação → Reuniões semanais → Relatórios

-- Contrato: status vem da aba Contrato do cliente (ASSINADO → concluída, ENVIADO → em andamento).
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

-- Pagamento: concluída se alguma parcela já está paga, em andamento se há pagamento parcial.
INSERT INTO "journey_steps" ("id", "key", "order", "status", "recurring", "due_at", "completed_at", "client_id", "owner_id", "updated_at")
SELECT substr(md5(random()::text || c.id || 'PAGAMENTO'), 1, 20), 'PAGAMENTO'::journey_key, 4,
       (CASE WHEN p.pago THEN 'CONCLUIDO' WHEN p.parcial THEN 'EM_ANDAMENTO' ELSE 'PENDENTE' END)::step_status,
       false, date_trunc('day', c.closed_at) + interval '3 days',
       CASE WHEN p.pago THEN coalesce(p.first_paid, now()) END,
       c.id, c.owner_id, now()
FROM "clients" c
CROSS JOIN LATERAL (
  SELECT bool_or(i.status::text = 'PAGO' AND i.amount > 0) AS pago, bool_or(i.status::text = 'PARCIAL' AND i.amount > 0) AS parcial,
         (SELECT min(pp.paid_at) FROM "payments" pp WHERE pp.client_id = c.id) AS first_paid
  FROM "installments" i WHERE i.client_id = c.id
) p
WHERE EXISTS (SELECT 1 FROM "journey_steps" s WHERE s.client_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM "journey_steps" s WHERE s.client_id = c.id AND s.key::text = 'PAGAMENTO');

UPDATE "journey_steps" SET "order" = CASE "key"::text
  WHEN 'GRUPO_CRIADO' THEN 1 WHEN 'BOAS_VINDAS' THEN 2 WHEN 'CONTRATO' THEN 3 WHEN 'PAGAMENTO' THEN 4 WHEN 'FORMULARIO' THEN 5
  WHEN 'BRIEFING' THEN 6 WHEN 'ONBOARDING' THEN 7 WHEN 'IMPLEMENTACAO' THEN 8 WHEN 'REUNIOES_SEMANAIS' THEN 9 WHEN 'RELATORIOS' THEN 10 ELSE "order" END;

UPDATE "settings" SET "value" = jsonb_set("value", '{stepDays,CONTRATO}', '2'::jsonb) WHERE "key" = 'journey' AND NOT ("value" -> 'stepDays' ? 'CONTRATO');
UPDATE "settings" SET "value" = jsonb_set("value", '{stepDays,PAGAMENTO}', '3'::jsonb) WHERE "key" = 'journey' AND NOT ("value" -> 'stepDays' ? 'PAGAMENTO');

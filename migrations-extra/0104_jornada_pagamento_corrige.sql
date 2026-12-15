-- Corrige a 0103: parcelas de R$ 0 (contrato ainda sem valor) contavam como pagas e concluíam a etapa "Pagamento".
-- Volta para pendente onde o cliente não tem nenhum pagamento de verdade registrado.
UPDATE "journey_steps" s SET "status" = 'PENDENTE', "completed_at" = NULL
WHERE s."key"::text = 'PAGAMENTO' AND s."status" <> 'PENDENTE'
  AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p.client_id = s.client_id AND p.amount > 0);

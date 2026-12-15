-- Novo valor da etapa "Pagamento" (em arquivo separado: o valor do enum só pode ser usado depois do commit desta transação).
ALTER TYPE "journey_key" ADD VALUE IF NOT EXISTS 'PAGAMENTO';

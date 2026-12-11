# Forte Company OS — Etapa 1: Fundação

Relatório da auditoria (Fase 1) e plano completo: https://claude.ai/artifact/XMhdKnsBEbxWiEJYh65x1H

## O que esta etapa entrega

| Item | Onde |
| --- | --- |
| Tabelas novas (só adiciona; nada existente é apagado) | `migrations-extra/0200_forte_os_fundacao.sql` |
| Modelo no código (Drizzle) | `src/db/schema.ts` (seção FORTE COMPANY OS) |
| Catálogo: 13 departamentos, 13 agentes, ferramentas, escopos de dados, ações críticas | `src/lib/os/catalog.ts` |
| Regras (evidência, dependências, ciclos, aprovação, teto de gasto, custo por modelo) | `src/lib/os/rules.ts` |
| Operações no banco (demandas, tarefas, evidência, comentários, aprovações, execuções) | `src/lib/os/service.ts` |
| Página de consulta (ADMIN e GESTOR) | `/forte-os` |
| Testes automatizados (banco em memória, dados fictícios) | `tests/` — `npm test` |

## Decisões técnicas

1. **Evoluir o FORTE CRM, não reconstruir.** O OS reaproveita usuários, clientes, leads e a tabela `tasks` (ganha colunas opcionais `request_id`, `department_id`, `agent_id`, `requires_evidence`, `evidence`).
2. **Catálogo versionado no código.** `syncOsCatalog` grava no banco no deploy de produção (via `scripts/migrate.ts`). Ele só atualiza registros com versão menor que `OS_CATALOG_VERSION` e nunca muda o `status` de um agente (ativar/pausar é decisão do CEO).
3. **Agentes nascem INATIVOS.** Nenhuma IA é chamada nesta etapa. A Etapa 2 liga a Claude API com teto diário por agente (`daily_budget_usd`) e registro de tokens e custo em `os_agent_runs`.
4. **Ações críticas** (publicar, enviar mensagem externa, mudar orçamento/contrato, pagar, contratar, apagar, assinar) só viram um pedido em `os_action_approvals`; executar exige status APROVADA, e só o perfil ADMIN (CEO) decide.
5. **Nenhuma tarefa do OS conclui sem evidência** (arquivo, link, registro ou texto) e sem as dependências concluídas.
6. **Previews de PR não migram mais o banco de produção.** `scripts/migrate.ts` só migra quando `VERCEL_ENV=production` (ou com `MIGRATE_ON_PREVIEW=1`). Consequência: o preview deste PR mostra a página `/forte-os` com o aviso "fundação ainda não aplicada"; as tabelas só aparecem após o merge.
7. **Testes com PGlite** (Postgres em memória) aplicando todas as migrações reais do repositório. O banco real nunca é usado em teste.

## Backup

Antes desta etapa, as 52 tabelas do CRM e o histórico de migrações foram copiados para o schema `backup_20261211` no mesmo banco (11/12/2026). Isso protege contra erro de dados desta etapa, mas não contra perda do banco: para isso é preciso o Supabase Pro (backup diário), pendente de aprovação do CEO.

## Achado lateral

`drizzle/0009_tarefas_kanban.sql` e `drizzle/0010_prospeccao.sql` não estão no `_journal.json`, então o migrador do Drizzle não as aplica (em produção foram aplicadas à mão). Os testes aplicam essas duas na ordem. Corrigir o journal fica para a etapa de saneamento.

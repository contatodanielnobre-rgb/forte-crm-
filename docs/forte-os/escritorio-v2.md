# Escritório virtual v2 — arquitetura e regras

Versão em produção desde 18/12/2026 (PRs #33 e #34). Custo adicional: zero.

## Visão geral

```
Ação no CRM (lead, etapa, cliente, agendamento, tarefa, criativo)
   └─ emitFlow()  (src/lib/os/hooks.ts)
        └─ runFlowSafe() → runFlow()  (src/lib/os/flows.ts)
             ├─ claim(): grava os_events com dedupe_key (nunca duplica)
             ├─ cria tarefas para o agente responsável (tasks.agent_id)
             ├─ notifica o humano responsável / o CEO
             └─ nível 3 → os_action_approvals (aguarda o CEO)
Cron diário 11h20 UTC (/api/salescop/routine) → runDailySweep()
Rotinas do Claude (tarefas agendadas) → tarefas 'Claude · <área>'
   └─ gatilho tasks_owner_from_category liga a tarefa ao agente
```

Os agentes de IA **não chamam modelo de IA dentro do CRM**. Eles são donos de filas e regras determinísticas. O trabalho de texto e análise é feito pelas rotinas agendadas do Claude, que registram o resultado como tarefas. O status de cada agente é calculado a partir de dados reais (`src/lib/os/status.ts`).

## Time

| Agente | Tipo | Departamento | Autonomia |
|---|---|---|---|
| Daniel Nobre (CEO) | Humano | Direção | 3 (aprova) |
| Aninha Lima | Humano | Marketing e Conteúdo | — |
| Dener Lippert | IA | Operações e Gestão | 2 |
| Pedro Sobral | IA | Marketing e Performance | 2 |
| Vinicios de Sá | IA | Comercial e Aquisição | 2 |
| Leticia Nobre | IA | Pré-vendas | 2 |
| Daniel Nobre (Closer) | IA | Comercial e Vendas | 2 |
| Railson | IA | Sucesso do Cliente | 2 |
| Paula Nobre | IA | Financeiro | 2 |

Reserva (inativos, fora do escritório): Aurora, Bento, Elisa, Fábio, Gael, Júlia.

Os usuários humanos Railson Filho e Paula Nobre do CRM não foram alterados.

## Níveis de autonomia

1. **Sugere**: só registra recomendação.
2. **Executa interno**: cria tarefas, notificações e registros dentro do CRM.
3. **Exige aprovação**: qualquer ação externa, financeira ou de orçamento vai para `os_action_approvals` e só segue com o "Aprovar" do CEO no Painel do CEO (`/forte-os`).

Nada é publicado, enviado a cliente, alterado em contas de anúncio ou em valores/contratos sem aprovação humana.

## Fluxos

- **Lead criado** → Vinicios qualifica.
- **Etapa "qualificado"** → Leticia agenda a reunião.
- **Reunião agendada/realizada, proposta, negociação** → Closer.
- **Agendamento em /agendar** → Leticia confirma; o Closer prepara a reunião.
- **Venda (etapa ganha)** → Paula lança contrato e cobrança; Dener inicia o onboarding; Railson monta o acompanhamento; o CEO é avisado.
- **Lead perdido sem motivo** → o Closer registra o motivo.
- **Pedido de criativo** → tarefa da Aninha (exige evidência, prazo de 3 dias). Concluída → Pedro sobe e testa.
- **Criativo em escala** → aprovação nível 3 para alterar orçamento.
- **Varredura diária**: tarefas atrasadas, clientes sem contato há 14 dias (Railson), criativos em teste há mais de 7 dias (Pedro), relatório diário do Dener.

Todos os fluxos são idempotentes (`os_events.dedupe_key`). Um erro de fluxo nunca derruba a ação do usuário: ele vira um evento `falha` no histórico.

## Telas

- `/escritorio`: escritório 3D com o time real, status reais, atualização a cada 30 s.
- `/forte-os`: Painel do CEO (Financeiro, Comercial, Marketing, Operações, Clientes, Agentes), aprovações pendentes e histórico.
- `/forte-os/agentes/<key>`: painel individual (missão, KPIs, tarefas com Iniciar/Concluir e evidência, erros, histórico, Ativar/Pausar).
- `/trafego/criativos`: módulo de criativos com métricas calculadas.

## Protocolo das rotinas do Claude

Cada rotina registra o trabalho como tarefa `source='kanban'`, atribuída ao Daniel, com `category = 'Claude · <Operações|Prospecção|Tráfego|Social Media|Financeiro|Agenda|Comercial|Clientes>'`. O gatilho do banco liga a tarefa ao agente da área. Só leitura e rascunhos; nada sai sem o Daniel.

## Limitações conhecidas

- Sem tabela de despesas: lucro e margem não são calculados.
- Sem dado de satisfação do cliente.
- Meta Ads: leitura dos últimos 7 dias por conta. Sem integração Google Ads ou TikTok.
- Sem execução de IA dentro do CRM. Exige chave da API do Claude com teto de gasto, a autorizar.
- Um único cron diário (plano atual da Vercel).
- Supabase no plano Free (sem backup diário automático).
- Aninha ainda não tem usuário no CRM. Quando tiver, o vínculo é automático pelo nome.

## Testes

`npm test` (vitest + PGlite): `tests/escritorio-fluxos.test.ts`, `tests/criativos-metricas.test.ts`, `tests/os-*.test.ts`.

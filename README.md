# FORTE CRM

Sistema de gestão comercial e operacional da **Forte Company** — leads, pipeline, clientes, jornada de entrega, financeiro, agenda, reuniões, ranking, relatórios e configurações, em uma única plataforma integrada.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Framework | Next.js 15 (App Router, Server Actions) + React 19 + TypeScript |
| Banco de dados | PostgreSQL (Supabase, Neon, Railway ou local) via Drizzle ORM |
| Autenticação | E-mail/senha (bcrypt) + sessão JWT em cookie httpOnly; permissões verificadas no servidor |
| UI | Tailwind CSS, lucide-react, Recharts, dnd-kit (Kanban), next-themes (claro/escuro) |
| Arquivos | Vercel Blob em produção (opcional) ou pasta `uploads/` local |
| Exportações | Excel (exceljs) e PDF (pdfkit) |

## Rodando localmente

```bash
npm install
cp .env.example .env          # ajuste DATABASE_URL e AUTH_SECRET
npm run db:migrate            # cria as tabelas
npm run dev                   # http://localhost:3000
```

No primeiro acesso o sistema abre `/setup` para criar o administrador. Etapas do pipeline, tipos de reunião, origens, motivos de perda e regras de pontuação padrão são criados automaticamente (editáveis em **Configurações**).

### Dados de demonstração

Em **Configurações → Dados de demonstração** você pode carregar (e depois remover com um clique) um conjunto de registros fictícios — todos marcados com a etiqueta `demo`. Também é possível semear pelo terminal:

```bash
npm run db:seed    # cria admin@fortecompany.com.br / forte1234 (se não existir) + dados demo
SKIP_DEMO=1 ADMIN_EMAIL=voce@empresa.com ADMIN_PASSWORD=suasenha npm run db:seed   # só o admin
```

Usuários demo usam a senha `demo1234` (ex.: `rafael.demo@fortecompany.com.br` — Comercial, `marina.demo@…` — Gestor, `camila.demo@…` — Operacional).

## Deploy (Vercel + Supabase/Neon)

1. Crie um banco PostgreSQL (Supabase: use a *connection string* do **pooler em modo transaction**; Neon: a string padrão).
2. Importe o repositório na Vercel e configure as variáveis de ambiente:
   - `DATABASE_URL` — string de conexão do Postgres
   - `AUTH_SECRET` — chave aleatória longa (`openssl rand -base64 48`)
   - `APP_TZ` — `America/Fortaleza` (fuso horário; `TZ` é reservada na Vercel)
   - `BLOB_READ_WRITE_TOKEN` — (recomendado) crie um Blob Store em *Storage* na Vercel para anexos persistentes. Sem ele, uploads vão para o disco, que não persiste em serverless.
3. As migrações rodam automaticamente no build (`npm run db:migrate && next build`). Para rodar manualmente: `DATABASE_URL=... npm run db:migrate`
4. Acesse a URL e conclua o `/setup`.

Qualquer outro host Node (Railway, Render, VPS com `npm run build && npm start`) funciona da mesma forma.

## Google Agenda (CRM → Google)

Cada usuário conecta a própria conta em **Meu perfil → Google Agenda**. A partir daí, todo compromisso em que ele é o responsável (Agenda, Pipeline, Clientes, reuniões semanais, FORTE CHAT) é criado/atualizado/removido na agenda do Google dele. Compromissos sem link ganham um **link do Google Meet** automaticamente, que volta para o campo "Link da reunião" no CRM. A sincronização é de mão única: alterações feitas no Google não voltam para o CRM. Falhas de sincronização nunca impedem salvar no CRM.

Configuração (uma vez, pelo administrador):

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto e ative a **Google Calendar API**.
2. Em **APIs e serviços → Tela de consentimento OAuth**, configure o app (tipo *Externo*), adicione o escopo `.../auth/calendar.events` e, enquanto estiver em modo *Teste*, cadastre os e-mails da equipe como usuários de teste.
3. Em **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**, adicione o URI de redirecionamento `https://SEU-DOMINIO/api/google/callback`.
4. Na Vercel, cadastre `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (e, se usar domínio próprio, `APP_URL`) e faça um novo deploy.

Os tokens ficam no banco criptografados (AES-256-GCM, chave derivada do `AUTH_SECRET`).

## Paper (paper.design) → Aprovações

O Paper não tem API REST pública; o CRM usa o **servidor MCP remoto** do Paper (`https://mcp.paper.design`), com login OAuth (registro automático do cliente + PKCE em `login.paper.design`). Uma conta Paper vale para a agência toda.

1. Um administrador abre **Configurações → Integrações → Conectar Paper** e entra com a conta da Forte no Paper. Não há variável de ambiente a configurar (opcional: `APP_URL` se usar domínio próprio).
2. Opcional: cole o link/nome do arquivo de artes. Sem ele, o CRM usa o arquivo aberto por último na conta.
3. Em **Aprovações → Nova aprovação → Do Paper**, marque os artboards na ordem do carrossel e clique em **Importar**. Cada arte é exportada em PNG e salva na gaveta das aprovações; daí em diante segue o fluxo normal (o link só vai ao cliente quando a equipe gerar e enviar).
4. **Testar conexão** (em Integrações) mostra as ferramentas que o Paper oferece e a resposta bruta do arquivo, útil se o Paper mudar o formato.

Os tokens ficam criptografados na tabela `settings` (chave `paper`). Não precisa de migração.

## Tráfego Pago (Meta Ads) — dashboard ao vivo

Menu **Tráfego Pago** (`/trafego`, permissão `ads.view`: Administrador, Gestor e Operacional). Lê ao vivo, pela Marketing API da Meta, todas as contas de anúncios a que o token tem acesso e mostra, por conta: investimento, resultados, custo por resultado, CTR, CPM e frequência dos últimos 7, 14 ou 30 dias completos comparados com o período anterior; gráficos diários; tabela por campanha; e o quadro **O que fazer agora** (campanha ativa sem entrega, gasto sem resultado, custo por resultado subindo/caindo, frequência alta, CTR baixo). O "resultado" de cada campanha é escolhido pelo objetivo e pelas ações disponíveis (compras, cadastros, conversas no WhatsApp, visitas ou cliques), sem somar tipos diferentes. **Nada é alterado nas contas.**

Configuração (uma vez):

1. No Gerenciador de Negócios da agência → **Usuários do sistema**, crie um usuário (função Administrador ou Funcionário) e atribua a ele as contas de anúncios dos clientes com permissão de **ver desempenho**.
2. Gere um token desse usuário para um app da Meta com a permissão **ads_read** (o mesmo app do WhatsApp serve).
3. Na Vercel, cadastre `META_ADS_ACCESS_TOKEN` e faça um novo deploy. O token fica só no servidor.

Regras de cálculo em `src/lib/meta-ads/insights.ts` (testadas em `tests/meta-ads-insights.test.ts`); chamadas à Meta em `src/lib/meta-ads/client.ts`.

## Estrutura

```
src/
  app/(auth)/login, setup        autenticação e configuração inicial
  app/(app)/                      área logada (layout com menu lateral + topo)
    dashboard, pipeline, clientes/[id], financeiro, agenda, jornada,
    reunioes, relatorios, ranking, configuracoes, perfil
  app/api/relatorios/export       exportação PDF/Excel
  app/api/uploads/[...path]       serve anexos locais (autenticado)
  db/schema.ts                    modelo de dados (Drizzle)
  lib/auth.ts, permissions.ts     sessão, perfis e matriz de permissões
  lib/services/                   regras de negócio: leads (automações), jornada,
                                  financeiro (parcelas/status), ranking (pontos), métricas, relatórios
  lib/demo.ts                     dados de demonstração (carregar/remover)
drizzle/                          migrações SQL
scripts/migrate.ts, seed.ts
```

## Perfis de acesso

| Perfil | Acesso |
| --- | --- |
| Administrador | Tudo: equipe, metas, pontuação, premiações, financeiro, configurações |
| Gestor | Pipeline e clientes de toda a equipe, indicadores, financeiro (leitura), jornada |
| Comercial | Seus leads e pipeline, agenda, reuniões, ranking e desempenho |
| Operacional | Clientes atribuídos, etapas de entrega, reuniões, tarefas e relatórios |

As verificações acontecem no servidor (`requirePermission` nas actions e `requirePage` nas páginas) — não apenas na interface.

## Automações implementadas

- Venda fechada no pipeline → cria o cliente, o contrato inicial, as parcelas e a jornada de entrega; pontua o vendedor e verifica bônus de meta.
- Contrato marcado como assinado → conclui a etapa *Contrato* da jornada (e vice-versa).
- Onboarding concluído → cliente passa de *Onboarding* para *Ativo*.
- Reunião comercial realizada → pontos no ranking; reunião de cliente realizada → etapa *Reuniões semanais* fica ativa; permite registrar ata e tarefas.
- Relatório entregue → etapa *Relatórios* fica ativa (recorrente).
- Parcelas vencidas → status *Em atraso* e destaque no financeiro; etapas fora do prazo → alertas na jornada e no dashboard.
- Notificações internas para atribuições, vendas e premiações.

## SALES COP AI — o policial de vendas com inteligência artificial

Módulo independente dentro do FORTE CRM (menu **SALES COP AI**) que **fiscaliza, investiga, planeja e executa** a operação comercial sobre os dados reais do CRM. Nada é simulado: sem credenciais externas, o agente trabalha só com as regras e informa o que falta configurar.

| Aba | O que faz |
| --- | --- |
| Central de Comando | KPIs da operação, **Índice de Saúde Comercial** (0–100, verde/amarelo/vermelho, critérios e pesos configuráveis), Relatório de Inteligência e chat com o agente |
| Plano de Ação | Plano diário gerado a partir das pendências reais; aprovar/editar/rejeitar; a aprovação cria **tarefas reais** (`tasks.source = salescop`, vinculadas ao lead) |
| Fiscalização Comercial | Regras 1–6 (primeiro contato, follow-up, leads parados, reuniões, propostas, responsabilidade) + sem movimentação, risco de perda e vendedores inativos; histórico de irregularidades |
| Desempenho da Equipe | Métricas individuais, ranking (40% produtividade + 60% resultado) e sinais de atenção |
| Investigação de Gargalos | Funil de 90 dias, queda entre etapas, fatos × hipóteses e recomendações |
| Relatórios Inteligentes | Diário, semanal, mensal, por vendedor, conversão, produtividade e gargalos (com narrativa da IA quando ativa) |
| Configurações do Agente | Nível de autonomia (Observador / Operacional / Gerente autônomo), regras, pesos do índice, rotina, IA, WhatsApp, log de execução |

**Permissões:** `salescop.view` (Admin, Gestor, Comercial — o Comercial vê só o próprio recorte), `salescop.manage` (Admin, Gestor), `salescop.settings` (Admin). O agente nunca exclui leads, altera financeiro, metas ou permissões.

**Banco:** migração `drizzle/0001_sales_cop_ai.sql` — tabelas `ai_action_plans`, `ai_plan_items`, `ai_findings`, `ai_execution_logs`, `ai_reports`, `whatsapp_messages`; colunas novas `leads.stage_entered_at`, `appointments.confirmed_at`, `tasks.lead_id/priority/source/plan_item_id`. Configurações em `settings.key = "salescop"`. O sistema é single-tenant (uma empresa por instância); o isolamento é por banco/deploy.

**Variáveis de ambiente (todas opcionais — o módulo degrada com aviso):**

| Variável | Uso |
| --- | --- |
| `OPENAI_API_KEY` | IA (chat, narrativa dos relatórios, function calling sobre o CRM). Chamadas só no backend. |
| `CRON_SECRET` | Protege `/api/salescop/routine`. Vercel Cron envia `Authorization: Bearer <CRON_SECRET>` automaticamente. |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` | WhatsApp Business Cloud API (Meta). Webhook: `https://<seu-dominio>/api/salescop/whatsapp`. |
| `WHATSAPP_TEMPLATE_DAILY` | Template aprovado (1 parâmetro de texto) para iniciar conversa fora da janela de 24h. |

**Rotina automática** (horários configuráveis): 08:00 investigação · 08:15 plano · 10:00 fiscalização · 12:00 parcial · 14:00 oportunidades · 16:00 fiscalização · 17:30 encerramento. O endpoint `GET /api/salescop/routine` executa apenas os passos cujo horário já passou e que ainda não rodaram no dia. Proteções: lock no banco (duas chamadas simultâneas → a segunda é ignorada), idempotência por dia (passo OK não repete), passo com erro é retentado na próxima chamada (máx. 3×/dia) e cada passo é isolado dos demais.

O `vercel.json` agenda **1 cron diário** (`20 11 * * *` = 08:20 em Fortaleza), compatível com o plano Hobby da Vercel: ele executa a investigação e o plano do dia. Para os sete horários (fiscalizações, parcial, oportunidades, encerramento) **sem VPS nem n8n**, cadastre um agendador externo gratuito (ex.: [cron-job.org](https://cron-job.org), GitHub Actions ou UptimeRobot) chamando a cada 15 min, em dias úteis, `https://<seu-dominio>/api/salescop/routine` com o header `Authorization: Bearer <CRON_SECRET>` (ou `x-cron-secret`). Chamadas extras são inofensivas: só rodam o que estiver pendente. `?step=plano` força um passo; `&force=1` repete um passo já executado.

**WhatsApp:** os usuários são identificados pelo telefone cadastrado no perfil. Mensagens recebidas são respondidas pelo agente (com IA, ou pelas regras). Ative a integração e os avisos em *Configurações do Agente*.


## FORTE CHAT — central de comunicação (WhatsApp) integrada ao CRM

Menu **FORTE CHAT** (`/forte-chat`) + **Minhas Tarefas** (`/forte-chat/tarefas`) + **Integração e etiquetas** (`/forte-chat/configuracoes`). Módulo aditivo: não altera pipeline, financeiro, dashboard nem SALES COP — apenas os usa.

| Recurso | Como funciona |
| --- | --- |
| Conversas | Uma conversa por número (sem duplicar contato; tolera o "9" extra dos celulares BR). Vincula automaticamente ao cliente/lead pelo telefone; números desconhecidos podem ser vinculados a um cadastro existente ou virar lead. |
| Mensagens | Texto, emojis, imagens, PDFs/documentos, vídeo, resposta a mensagem, encaminhar (até 10 conversas), copiar, excluir (no CRM — a Cloud API não apaga no celular do contato). Enter envia, Shift+Enter quebra linha. Status enviado/entregue/lido via webhook. |
| Áudio | Gravação real do microfone em **Ogg/Opus** (opus-recorder/WebAssembly — formato de mensagem de voz do WhatsApp), com cronômetro, pausa, cancelar, ouvir antes de enviar e excluir. |
| Tempo real | Polling curto (3 s com a conversa aberta, 6 s na lista, 15 s com a aba oculta) — compatível com funções serverless. |
| Agendar tarefa | 9 tipos (mensagem, áudio, documento, imagem, ligação, follow-up, reunião, retornar contato, outra), recorrência, anexo/áudio. Aparece na **Agenda**, em **Minhas Tarefas**, no painel do contato e na tabela `tasks` (SALES COP vê). Reunião cria compromisso real e aplica a automação do pipeline. |
| Processador | `/api/chat/scheduler` (Bearer `CRON_SECRET`): trava atômica `FOR UPDATE SKIP LOCKED`, chave de idempotência por tarefa (nunca envia 2x), backoff 5/10/20 min para erros transitórios, travas órfãs resolvidas sem reenviar às cegas, lembretes no horário. Também roda junto de `/api/salescop/routine` e quando alguém usa o chat. |
| Honestidade | Envio só vira **Enviada** com o `wamid` da Meta. Fora da janela de 24h (ou sem integração) a tarefa vira **Aguardando envio manual** com aviso ao responsável — botão "Enviar agora" depois que o contato responder, ou "Concluí por fora" (fica **Concluída**, nunca Enviada). |
| Etiquetas | Coloridas, CRUD em Configurações; gravadas no **cadastro do lead e do cliente** (`chat_contact_labels`). |
| Pipeline | Etapa visível e editável no painel (usa a mesma action do Kanban: permissões, motivo de perda, venda fechada → cliente). Envios, áudios, documentos, ligações, reuniões e follow-ups entram no histórico (`interactions`). |
| Permissões | `chat.view` (todos os perfis — vê conversas que atende, dos seus leads/clientes e, se habilitado, as sem responsável), `chat.viewAll` e `chat.manage` (Admin, Gestor). Arquivos só via `/api/chat/media/[id]` com checagem de acesso. |

**Banco:** migração aditiva `drizzle/0002_forte_chat.sql` — `chat_conversations`, `chat_messages`, `chat_media`, `chat_labels`, `chat_contact_labels`, `chat_favorites`, `chat_scheduled_tasks`, `chat_task_attempts`.

**Webhook:** o app da Meta aceita uma URL — a já cadastrada `https://<dominio>/api/salescop/whatsapp` passou a atender os dois módulos (equipe → SALES COP; contatos → FORTE CHAT). `/api/chat/whatsapp` é equivalente. Com `WHATSAPP_APP_SECRET` a assinatura é obrigatória.

**Para ativar em produção:** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_BUSINESS_ACCOUNT_ID` (modelos), `BLOB_READ_WRITE_TOKEN` (arquivos; uploads acima de 4 MB vão direto do navegador para o Blob) e `CRON_SECRET` + um agendador externo (cron-job.org) chamando `/api/chat/scheduler` a cada 1–5 min. A tela **Integração** mostra o checklist do que falta. Fotos de perfil não são disponibilizadas pela Cloud API (o chat usa iniciais).

## Programa de afiliados

- **Equipe** (`/afiliados`, Admin e Gestor): cadastra/aprova/bloqueia afiliados, liga leads ou clientes que chegaram por fora do link, vê o painel de cada afiliado. **Só o Admin** paga ou recusa saques (anexando o comprovante) e muda as regras.
- **Afiliado** (`/afiliado`, login próprio, separado da equipe): cards de contas ativas, comissão total, saques, saldo a liberar e disponível (+ Sacar), liberações futuras, link de indicação com divisão entre comissão e desconto do indicado, histórico de saques, extrato de indicações e dados bancários. Cadastro em `/afiliado/cadastro` (fica aguardando aprovação).
- **Link público** `/indicacao/<código>`: formulário que cria o lead na etapa padrão (origem "Indicação"), já marcado com o afiliado e com o desconto prometido nas observações.
- **Comissão única por indicação**: % do valor do contrato (total − desconto) gerada no 1º pagamento do cliente indicado registrado no Financeiro; fica "a liberar" pelos dias de carência e depois vira saldo disponível. Se o pagamento for removido, a comissão é refeita sobre o próximo pagamento (ou some). Nada no Financeiro foi alterado: o cálculo roda ao abrir as telas de afiliados (`src/lib/affiliates/core.ts`).
- Padrões (editáveis na tela): 10% para dividir, 10% de comissão sugerida, 30 dias para liberar, saque mínimo R$ 50. Migração `0008_afiliados` (só tabelas novas). Opcional: `NEXT_PUBLIC_APP_URL` para fixar o endereço usado nos links.

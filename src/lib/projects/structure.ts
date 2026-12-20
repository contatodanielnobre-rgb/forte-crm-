/**
 * Estrutura padrão de pastas de cada projeto (cliente) da Forte Company.
 * Cada cliente ganha as 8 subpastas abaixo, cada uma com um README.md editável no CRM.
 * As mesmas pastas são gravadas na pasta local (C:\Cloudcode\Forte Company\<cliente>\...) e no backup do Google Drive.
 * Arquivo puro (sem banco): usado no servidor, no navegador e nos testes.
 */

export type ProjectFolderKey = "canonicos" | "criterios" | "agenda" | "dossie" | "cruzamento" | "skills" | "encadeamento" | "versionamento";

export type ProjectContext = { name: string; company?: string | null; segment?: string | null; service?: string | null; createdAt?: Date };

export const DEFAULT_LOCAL_ROOT = "C:\\Cloudcode\\Forte Company";

const today = (d = new Date()) => d.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" });
const header = (title: string, c: ProjectContext) => `# ${title} — ${c.name}\n\n_Forte Company · projeto ${c.name}${c.company && c.company !== c.name ? ` (${c.company})` : ""} · criado em ${today(c.createdAt)} · versão 1.0_\n`;

export const PROJECT_FOLDERS: { key: ProjectFolderKey; dir: string; label: string; description: string; template: (c: ProjectContext) => string }[] = [
  {
    key: "canonicos", dir: "canônicos", label: "Canônicos",
    description: "Fonte única da verdade do projeto: documentos oficiais aprovados pelo Daniel.",
    template: (c) => `${header("Canônicos", c)}
## O que vai nesta pasta
Documentos oficiais e aprovados deste projeto: contrato vigente, proposta aceita, briefing aprovado, tom de voz da marca, identidade visual. Se algo conflitar com outra pasta, vale o que está aqui.

## Documentos canônicos
| Documento | Versão vigente | Aprovado por | Data da aprovação | Link |
|---|---|---|---|---|
| Contrato | | | | |
| Proposta | | | | |
| Briefing | | | | |
| Tom de voz da marca | | | | |
| Identidade visual | | | | |
`,
  },
  {
    key: "criterios", dir: "critérios", label: "Critérios",
    description: "Critérios de aprovação, de qualidade e de sucesso do projeto.",
    template: (c) => `${header("Critérios", c)}
## O que vai nesta pasta
Os critérios que decidem se uma entrega está pronta e se o projeto está dando resultado.

## Critérios de sucesso (KPIs)
| Indicador | Meta | Prazo | Como medir |
|---|---|---|---|
| Vendas do cliente | | | |
| Faturamento do cliente | | | |
| Custo por lead | | | |
| Leads qualificados por mês | | | |

## Critérios de aprovação de conteúdo
- Está no tom de voz da marca?
- O gancho prende nos 3 primeiros segundos?
- Tem CTA claro?
- Foi aprovado pelo Daniel antes de ir ao cliente?
- Foi aprovado pelo cliente antes de publicar?

## Critérios de alerta (avisar o Daniel na hora)
- Cliente insatisfeito
- Campanha com resultado ruim
- Entrega atrasada
`,
  },
  {
    key: "agenda", dir: "agenda", label: "Agenda",
    description: "Reuniões, prazos e rotinas do projeto.",
    template: (c) => `${header("Agenda", c)}
## O que vai nesta pasta
Reuniões, prazos e rotinas deste projeto. A lista de compromissos do CRM é gravada automaticamente em \`compromissos.md\`.

## Registro de reunião
- **Data e horário:**
- **Tipo:** alinhamento · onboarding · relatório mensal
- **Participantes:**
- **Pauta:**
- **Decisões tomadas:**
- **Próximos passos (responsável e prazo):**

## Rotinas do projeto
| Rotina | Frequência | Dia / horário | Responsável |
|---|---|---|---|
| Reunião com o cliente | | | Daniel |
| Relatório de resultados | Mensal | | Claude |
| Revisão de campanhas | Semanal | | Claude |
`,
  },
  {
    key: "dossie", dir: "dossiê", label: "Dossiê",
    description: "Quem é o cliente, o que vende, dores, contrato e histórico.",
    template: (c) => `${header("Dossiê", c)}
## O que vai nesta pasta
Dossiê completo do cliente. Os dados cadastrados no CRM são gravados automaticamente em \`dados-do-crm.md\`; aqui fica o que a equipe aprende sobre o negócio.

## Negócio do cliente
- **Segmento:** ${c.segment ?? ""}
- **Serviço contratado:** ${c.service ?? ""}
- **Faturamento mensal estimado:**
- **Ticket médio:**
- **Equipe comercial:**
- **Principais produtos / serviços:**
- **Público-alvo:**
- **Concorrentes:**
- **Dores principais:**

## Marketing
- **Instagram / site:**
- **Conta de anúncios (Meta):**
- **Verba mensal de anúncios:**
- **Histórico de tráfego:**
- **Acessos concedidos:**
- **Tom de voz da marca:**
`,
  },
  {
    key: "cruzamento", dir: "cruzamento relacional", label: "Cruzamento relacional",
    description: "Relações com outros clientes, leads, parceiros e oportunidades.",
    template: (c) => `${header("Cruzamento relacional", c)}
## O que vai nesta pasta
Relações deste projeto com outros clientes, leads, parceiros e indicações. Serve para replicar o que funciona e achar upsell.

## Mapa de relações
| Entidade | Tipo de relação | Observação | Oportunidade |
|---|---|---|---|
| | indicou · parceiro · concorrente · mesmo segmento | | |

## Padrões observados
- **Padrão:** (criativo, público, oferta, horário)
- **Evidência / dado:**
- **Onde replicar:**

## Oportunidades de upsell
| Plano atual | Plano sugerido | Motivo | Status |
|---|---|---|---|
| | | | |
`,
  },
  {
    key: "skills", dir: "skills", label: "Skills",
    description: "Procedimentos que o Claude e a equipe executam neste projeto.",
    template: (c) => `${header("Skills", c)}
## O que vai nesta pasta
Procedimentos repetíveis usados neste projeto (roteiros, campanhas, relatórios). Um arquivo .md por skill.

## Skills em uso
| Skill | Quem executa | Precisa de aprovação do Daniel? | Status |
|---|---|---|---|
| Roteiro de criativos | Claude | sim | |
| Campanha Meta Ads | Claude | sim | |
| Relatório mensal | Claude | sim | |
| Gravação e arte | Aninha | sim | |
`,
  },
  {
    key: "encadeamento", dir: "encadeamento", label: "Encadeamento",
    description: "Fluxos de ponta a ponta do projeto, com gatilhos e responsáveis.",
    template: (c) => `${header("Encadeamento", c)}
## O que vai nesta pasta
Os fluxos que ligam as skills em sequência neste projeto.

## Fluxo de entrada do cliente
| # | Etapa | Responsável | Prazo | Aprovação do Daniel? |
|---|---|---|---|---|
| 1 | Grupo de WhatsApp | | | |
| 2 | Boas-vindas | | | sim |
| 3 | Contrato e assinatura | | | sim |
| 4 | Cobrança | | | |
| 5 | Briefing | | | |
| 6 | Primeiro conteúdo | | | sim |

## Pontos de atenção
- **Onde costuma travar:**
- **O que fazer se travar:**
`,
  },
  {
    key: "versionamento", dir: "versionamento", label: "Versionamento",
    description: "Registro das mudanças nos documentos do projeto.",
    template: (c) => `${header("Versionamento", c)}
## O que vai nesta pasta
Registro das mudanças nos documentos deste projeto. Cada vez que um README é salvo no CRM, uma linha entra automaticamente em \`historico.md\`.

## Convenção de versões
- **Major (2.0):** mudança de regra, preço, escopo ou processo.
- **Minor (1.1):** ajuste de conteúdo sem mudar a regra.
`,
  },
];

export const FOLDER_BY_KEY = Object.fromEntries(PROJECT_FOLDERS.map((f) => [f.key, f])) as Record<ProjectFolderKey, (typeof PROJECT_FOLDERS)[number]>;
export const isFolderKey = (k: string): k is ProjectFolderKey => k in FOLDER_BY_KEY;

/** Nome de pasta seguro no Windows (sem \ / : * ? " < > |, sem ponto/espaço no fim). */
export function safeDirName(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  return (clean || "Projeto").slice(0, 80);
}

/** Pasta do projeto: o nome do cliente; se houver dois clientes com o mesmo nome, o id curto diferencia. */
export function projectDirName(client: { id: string; name: string }, duplicates = false) {
  return duplicates ? `${safeDirName(client.name)} (${client.id.slice(0, 6)})` : safeDirName(client.name);
}

export type ProjectFile = { path: string; content: string };

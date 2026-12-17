import type { Role } from "@/db/schema";

export const ROLE_LABEL: Record<Role, string> = { ADMIN: "Administrador", GESTOR: "Gestor", COMERCIAL: "Comercial", OPERACIONAL: "Operacional" };

export type Permission =
  | "dashboard.view" | "pipeline.view" | "pipeline.manage" | "pipeline.viewAll" | "clients.view" | "clients.viewAll" | "clients.manage"
  | "finance.view" | "finance.manage" | "agenda.view" | "journey.manage" | "meetings.view" | "reports.view" | "ranking.view"
  | "settings.manage" | "users.manage" | "goals.manage" | "scoring.manage" | "awards.manage" | "demo.manage"
  // SALES COP AI: view = acessa o módulo (Comercial vê só o próprio recorte); manage = aprova planos, resolve irregularidades, roda análises; settings = configura o agente
  | "salescop.view" | "salescop.manage" | "salescop.settings"
  // FORTE CHAT: view = usa o chat (só conversas autorizadas); viewAll = vê/atribui todas as conversas; manage = etiquetas e configurações do chat
  | "chat.view" | "chat.viewAll" | "chat.manage"
  // CRIADOR DE CONTEÚDO (IA): carrosséis, logos, thumbnails e vídeos. Só gestão usa (gasta créditos de IA).
  | "creator.use"
  // APROVAÇÕES: enviar carrosséis por link para o cliente aprovar e acompanhar as respostas
  | "approvals.manage"
  // AFILIADOS: view = vê afiliados, indicações e comissões e cadastra afiliados; payouts = paga/recusa saques e muda as regras do programa
  | "affiliates.view" | "affiliates.payouts"
  // ORGANIZADOR DE TAREFAS
  | "tasks.view"
  | "prospeccao.view"
  // FORTE OS: ver departamentos, agentes, demandas e aprovações (decidir ações críticas é só do ADMIN/CEO, checado no serviço)
  | "os.view"
  // TRÁFEGO PAGO: ver as campanhas Meta Ads dos clientes (somente leitura)
  | "ads.view";

const MATRIX: Record<Role, Permission[]> = {
  ADMIN: ["ads.view", "os.view", "tasks.view", "prospeccao.view", "creator.use", "approvals.manage", "dashboard.view", "pipeline.view", "pipeline.manage", "pipeline.viewAll", "clients.view", "clients.viewAll", "clients.manage", "finance.view", "finance.manage", "agenda.view", "journey.manage", "meetings.view", "reports.view", "ranking.view", "settings.manage", "users.manage", "goals.manage", "scoring.manage", "awards.manage", "demo.manage", "salescop.view", "salescop.manage", "salescop.settings", "chat.view", "chat.viewAll", "chat.manage", "affiliates.view", "affiliates.payouts"],
  GESTOR: ["ads.view", "os.view", "tasks.view", "prospeccao.view", "creator.use", "approvals.manage", "dashboard.view", "pipeline.view", "pipeline.manage", "pipeline.viewAll", "clients.view", "clients.viewAll", "clients.manage", "finance.view", "agenda.view", "journey.manage", "meetings.view", "reports.view", "ranking.view", "salescop.view", "salescop.manage", "chat.view", "chat.viewAll", "chat.manage", "affiliates.view"],
  COMERCIAL: ["tasks.view", "prospeccao.view", "dashboard.view", "pipeline.view", "pipeline.manage", "clients.view", "agenda.view", "meetings.view", "ranking.view", "salescop.view", "chat.view"],
  OPERACIONAL: ["ads.view", "tasks.view", "prospeccao.view", "approvals.manage", "dashboard.view", "clients.view", "agenda.view", "journey.manage", "meetings.view", "ranking.view", "chat.view"],
};

export const can = (role: Role, p: Permission) => MATRIX[role]?.includes(p) ?? false;
export const isManager = (role: Role) => role === "ADMIN" || role === "GESTOR";

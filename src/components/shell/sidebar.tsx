"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, KanbanSquare, Users, Wallet, CalendarDays, Route, Video, BarChart3, Trophy, Settings, X, ShieldCheck, MessageCircle, ListChecks, Wand2, CheckCheck, Handshake, ClipboardList, Crosshair, Paintbrush, PanelLeftClose, PanelLeftOpen, Building2, Network } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { useUiPrefs } from "./ui-prefs-provider";
import { cn } from "@/lib/utils";
import type { Role } from "@/db/schema";
import { can, type Permission } from "@/lib/permissions";
import { Megaphone, BadgeDollarSign, Clapperboard } from "lucide-react";

export const NAV: { href: string; label: string; icon: typeof LayoutDashboard; perm: Permission }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, perm: "dashboard.view" },
  { href: "/forte-os", label: "Forte OS", icon: Network, perm: "os.view" },
  { href: "/escritorio", label: "Escritório virtual", icon: Building2, perm: "dashboard.view" },
  { href: "/forte-chat", label: "FORTE CHAT", icon: MessageCircle, perm: "chat.view" },
  { href: "/forte-chat/tarefas", label: "Minhas Tarefas", icon: ListChecks, perm: "chat.view" },
  { href: "/tarefas", label: "Organizador de Tarefas", icon: ClipboardList, perm: "tasks.view" },
  { href: "/prospeccao", label: "Prospecção", icon: Crosshair, perm: "prospeccao.view" },
  { href: "/pipeline", label: "Pipeline de Vendas", icon: KanbanSquare, perm: "pipeline.view" },
  { href: "/clientes", label: "Clientes", icon: Users, perm: "clients.view" },
  { href: "/financeiro", label: "Financeiro", icon: Wallet, perm: "finance.view" },
  { href: "/agenda", label: "Agenda", icon: CalendarDays, perm: "agenda.view" },
  { href: "/jornada", label: "Jornada do Cliente", icon: Route, perm: "clients.view" },
  { href: "/reunioes", label: "Reuniões", icon: Video, perm: "meetings.view" },
  { href: "/relatorios", label: "Relatórios", icon: BarChart3, perm: "reports.view" },
  { href: "/ranking", label: "Ranking de Vendas", icon: Trophy, perm: "ranking.view" },
  { href: "/sales-cop", label: "SALES COP AI", icon: ShieldCheck, perm: "salescop.view" },
  { href: "/criador", label: "Criador de Conteúdo", icon: Wand2, perm: "creator.use" },
  { href: "/trafego", label: "Tráfego Pago", icon: BadgeDollarSign, perm: "ads.view" },
  { href: "/trafego/criativos", label: "Criativos", icon: Clapperboard, perm: "ads.view" },
  { href: "/social-midia", label: "Cliente Social Mídia", icon: Megaphone, perm: "approvals.manage" },
  { href: "/aprovacoes", label: "Aprovações", icon: CheckCheck, perm: "approvals.manage" },
  { href: "/afiliados", label: "Afiliados", icon: Handshake, perm: "affiliates.view" },
  { href: "/configuracoes", label: "Configurações", icon: Settings, perm: "settings.manage" },
];

export function Sidebar({ role, open, onClose }: { role: Role; open: boolean; onClose: () => void; companyName?: string }) {
  const path = usePathname();
  const { prefs, patch, openCustomize } = useUiPrefs();
  const col = prefs.collapsed; // recolhido só no desktop; no celular o menu abre inteiro
  const iconBtn = "grid place-items-center w-7 h-8 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition";
  return (
    <>
      <div className={cn("fixed inset-0 z-40 bg-black/50 lg:hidden transition", open ? "opacity-100" : "opacity-0 pointer-events-none")} onClick={onClose} />
      <aside className={cn("fixed z-40 inset-y-0 left-0 w-[260px] bg-[#0a0a0c] text-white flex flex-col border-r border-white/5 transition-[transform,width] duration-200 lg:translate-x-0", col && "lg:w-[76px]", open ? "translate-x-0" : "-translate-x-full")}>
        <div className={cn("border-b border-white/5 pl-4 pr-2", col ? "lg:px-2 lg:py-3 lg:flex lg:flex-col lg:items-center lg:gap-2" : "")}>
          <div className={cn("h-16 flex items-center justify-between gap-2", col && "lg:h-auto lg:justify-center")}>
            <Link href="/dashboard" className="flex items-center min-w-0" title="Forte Company">
              <BrandLogo size={22} textClassName="tracking-[0.07em]" className={cn(col && "lg:hidden")} />
              <BrandLogo size={30} iconOnly className={cn("hidden", col && "lg:inline-flex")} />
            </Link>
            <div className={cn("flex items-center gap-0.5 shrink-0", col && "lg:hidden")}>
              <button onClick={() => openCustomize("aparencia")} className={iconBtn} title="Personalizar" aria-label="Personalizar"><Paintbrush size={16} /></button>
              <button onClick={() => patch({ collapsed: true })} className={cn(iconBtn, "hidden lg:grid")} title="Recolher menu" aria-label="Recolher menu"><PanelLeftClose size={17} /></button>
              <button onClick={onClose} className={cn(iconBtn, "lg:hidden")} aria-label="Fechar menu"><X size={17} /></button>
            </div>
          </div>
          {col && (
            <div className="hidden lg:flex flex-col items-center gap-1">
              <button onClick={() => openCustomize("aparencia")} className={iconBtn} title="Personalizar" aria-label="Personalizar"><Paintbrush size={16} /></button>
              <button onClick={() => patch({ collapsed: false })} className={iconBtn} title="Expandir menu" aria-label="Expandir menu"><PanelLeftOpen size={17} /></button>
            </div>
          )}
        </div>
        <nav className={cn("flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-0.5", col && "lg:px-2")}>
          {NAV.filter((n) => can(role, n.perm)).map((n) => {
            const active = n.href === "/forte-chat" ? path === n.href || path.startsWith("/forte-chat/configuracoes") : path === n.href || path.startsWith(n.href + "/");
            return (
              <Link key={n.href} href={n.href} onClick={onClose} title={col ? n.label : undefined} className={cn("nav-item", active && "active", n.href === "/sales-cop" && "mt-2 border border-brand/30 bg-gradient-to-r from-brand/10 to-transparent", col && "lg:justify-center lg:px-0")}>
                <n.icon size={18} className={cn("shrink-0", n.href === "/sales-cop" ? "text-brand" : n.href === "/forte-chat" ? "text-gold" : undefined)} />
                <span className={cn("truncate", (n.href === "/sales-cop" || n.href === "/forte-chat") && "font-semibold tracking-wide text-white", col && "lg:hidden")}>{n.label}</span>
                {n.href === "/sales-cop" && <span className={cn("ml-auto text-[9px] font-bold tracking-widest text-brand", col && "lg:hidden")}>AI</span>}
              </Link>
            );
          })}
        </nav>
        <div className={cn("p-4 text-[11px] text-white/30 border-t border-white/5", col && "lg:hidden")}>FORTE CRM · Marketing e Vendas</div>
      </aside>
    </>
  );
}

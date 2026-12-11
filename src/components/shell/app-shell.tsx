"use client";
import * as React from "react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { NotificationWatcher } from "./notification-watcher";
import { ToastProvider } from "@/components/toast";
import { AppTour } from "./app-tour";
import type { SessionUser } from "@/lib/auth";
import { markNotificationsRead } from "@/app/(app)/actions";
import { UiPrefsProvider, useUiPrefs } from "./ui-prefs-provider";
import { CustomizeModal } from "./customize-modal";
import type { UiPrefs } from "@/lib/ui-prefs";
import { cn } from "@/lib/utils";

export function AppShell({ prefs, ...rest }: React.ComponentProps<typeof Shell> & { prefs: UiPrefs }) {
  return <UiPrefsProvider initial={prefs}><Shell {...rest} /></UiPrefsProvider>;
}

function Shell({ user, companyName, notifications, unread, children }: { user: SessionUser; companyName: string; notifications: React.ComponentProps<typeof Topbar>["notifications"]; unread: number; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  // o sininho se atualiza sozinho: o que chega com a tela aberta (ex.: resposta de um cliente) aparece sem recarregar
  const [live, setLive] = React.useState({ notifications, unread });
  React.useEffect(() => setLive({ notifications, unread }), [notifications, unread]);
  const { prefs } = useUiPrefs();
  const markRead = React.useCallback(async () => { setLive((s) => ({ ...s, unread: 0 })); await markNotificationsRead(); }, []);
  return (
    <ToastProvider>
      <AppTour />
      <NotificationWatcher initial={notifications} onData={setLive} />
      <Sidebar role={user.role} open={open} onClose={() => setOpen(false)} companyName={companyName} />
      <CustomizeModal user={user} />
      <div className={cn("min-h-screen flex flex-col transition-[padding] duration-200", prefs.collapsed ? "lg:pl-[76px]" : "lg:pl-[260px]")}>
        <Topbar user={user} onMenu={() => setOpen(true)} notifications={live.notifications} unread={live.unread} markRead={markRead} />
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </ToastProvider>
  );
}

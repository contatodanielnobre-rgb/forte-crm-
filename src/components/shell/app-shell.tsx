"use client";
import * as React from "react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { NotificationWatcher } from "./notification-watcher";
import { ToastProvider } from "@/components/toast";
import { AppTour } from "./app-tour";
import type { SessionUser } from "@/lib/auth";
import { markNotificationsRead } from "@/app/(app)/actions";

export function AppShell({ user, companyName, notifications, unread, children }: { user: SessionUser; companyName: string; notifications: React.ComponentProps<typeof Topbar>["notifications"]; unread: number; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  // o sininho se atualiza sozinho: o que chega com a tela aberta (ex.: resposta de um cliente) aparece sem recarregar
  const [live, setLive] = React.useState({ notifications, unread });
  React.useEffect(() => setLive({ notifications, unread }), [notifications, unread]);
  const markRead = React.useCallback(async () => { setLive((s) => ({ ...s, unread: 0 })); await markNotificationsRead(); }, []);
  return (
    <ToastProvider>
      <AppTour />
      <NotificationWatcher initial={notifications} onData={setLive} />
      <Sidebar role={user.role} open={open} onClose={() => setOpen(false)} companyName={companyName} />
      <div className="lg:pl-[260px] min-h-screen flex flex-col">
        <Topbar user={user} onMenu={() => setOpen(true)} notifications={live.notifications} unread={live.unread} markRead={markRead} />
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </ToastProvider>
  );
}

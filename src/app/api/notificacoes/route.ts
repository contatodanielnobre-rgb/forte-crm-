import { after, NextResponse } from "next/server";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db, t } from "@/db";
import { getSession } from "@/lib/auth";
import { reviveAll } from "@/lib/approvals/agent";

export const dynamic = "force-dynamic";

/** os avisos do usuário logado, para o sininho se atualizar sem recarregar a tela */
export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  const [notifications, [{ c: unread }]] = await Promise.all([
    db.select().from(t.notifications).where(eq(t.notifications.userId, user.id)).orderBy(desc(t.notifications.createdAt)).limit(15),
    db.select({ c: count() }).from(t.notifications).where(and(eq(t.notifications.userId, user.id), isNull(t.notifications.readAt))),
  ]);
  // com alguém no CRM, um ajuste da IA que parou no meio volta a andar (importa no reenvio automático)
  after(() => reviveAll().catch(() => null));
  return NextResponse.json({ notifications, unread }, { headers: { "Cache-Control": "no-store" } });
}

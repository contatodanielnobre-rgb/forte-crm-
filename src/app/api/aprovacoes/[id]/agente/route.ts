/* Andamento dos ajustes da IA, consultado pela tela enquanto trabalha (e retoma o que tiver parado). */
import { after, NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { agentState, reviveStale } from "@/lib/approvals/agent";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !can(user.role, "approvals.manage")) return NextResponse.json({ error: "Sem acesso" }, { status: 401 });
  const [a] = await db.select().from(t.approvals).where(eq(t.approvals.id, (await params).id));
  if (!a) return NextResponse.json({ error: "Não encontrada" }, { status: 404 });
  const { state, rows } = await agentState(a);
  after(() => reviveStale(rows).catch((e) => console.error("[agente] retomar", e instanceof Error ? e.message : e)));
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}

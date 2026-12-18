import { NextResponse, type NextRequest } from "next/server";
import { runRoutine } from "@/lib/salescop/routine";
import { processDueChatTasks } from "@/lib/chat/tasks";
import { runBillingReminders } from "@/lib/services/billing";
import { notifyRenewals } from "@/lib/services/renewals";
import { runScheduledDriveBackup } from "@/lib/google/drive";
import type { RoutineStepKey } from "@/lib/salescop/settings";
import { db } from "@/db";
import { runDailySweep } from "@/lib/os/flows";
import type { OsDb } from "@/lib/os/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Rotina automática do SALES COP AI.
 * Chamado pelo Vercel Cron (vercel.json) ou por n8n/outro agendador: Authorization: Bearer <CRON_SECRET> (ou header x-cron-secret).
 * Sem parâmetros executa os passos cujo horário já passou e ainda não rodaram hoje; ?step=plano força um passo específico.
 */
async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7) : req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secret") ?? "";
  if (given !== secret) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const step = req.nextUrl.searchParams.get("step") as RoutineStepKey | null;
  const force = req.nextUrl.searchParams.get("force") === "1";
  const result = await runRoutine({ step: step ?? undefined, force });
  // FORTE CHAT: aproveita o mesmo agendador para processar envios agendados (o endpoint próprio é /api/chat/scheduler)
  const chat = await processDueChatTasks(25).catch((e) => ({ error: (e as Error).message }));
  // Renovação de contratos: avisos de 30 dias, 7 dias e vencido (idempotente)
  const renewals = await notifyRenewals().catch((e) => ({ error: (e as Error).message }));
  // Cobrança automática: lembretes de parcelas (3 dias antes, no dia, 1 e 7 dias depois), uma vez cada
  const billing = await runBillingReminders().catch((e) => ({ error: (e as Error).message }));
  // Escritório: varredura diária do Head de Operações (atrasos), Sucesso do Cliente (clientes sem contato) e Tráfego (testes vencidos)
  const escritorio = await runDailySweep(db as unknown as OsDb).catch((e) => ({ error: (e as Error).message }));
  // Backup das pastas dos projetos no Google Drive (só se ligado em Configurações → Pastas e backup; uma vez por dia)
  const driveBackup = await runScheduledDriveBackup().catch((e) => ({ error: (e as Error).message }));
  return NextResponse.json({ ok: true, at: new Date().toISOString(), ...result, chat, renewals, billing, escritorio, driveBackup });
}
export const GET = handle;
export const POST = handle;

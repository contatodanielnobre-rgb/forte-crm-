import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { disconnectAccount } from "@/lib/google/calendar";

export const dynamic = "force-dynamic";

/** Desconecta (e revoga) o Google Agenda do usuário logado. */
export async function POST(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });
  await disconnectAccount(user.id);
  await audit(user.id, "update", "google_account", user.id, "Google Agenda desconectado");
  return NextResponse.redirect(`${req.nextUrl.origin}/agenda?google=desconectado`, 303);
}

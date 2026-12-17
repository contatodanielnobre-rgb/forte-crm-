import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { authSecret } from "@/lib/secret";

const PUBLIC = ["/login", "/setup", "/privacidade", "/api/health", "/api/salescop/routine", "/api/salescop/whatsapp", "/api/chat/whatsapp", "/api/chat/scheduler", "/api/chat/zernio", "/api/chat-media/", "/aprovar/", "/api/aprovar/", "/reaprovar/", "/api/agente", "/afiliado/", "/indicacao/", "/portal/", "/api/leads/entrada", "/contato", "/agendar", "/api/phantombuster/webhook"]; // /api/leads/entrada, /contato e /api/phantombuster/webhook recebem leads (chave própria); /agendar é a página pública de agendamento; /portal é o Portal do cliente (link secreto, só leitura); rotas do SALES COP/FORTE CHAT são protegidas por segredo próprio (CRON_SECRET / WHATSAPP_VERIFY_TOKEN / ZERNIO_WEBHOOK_SECRET; /api/chat-media usa link assinado e temporário); /aprovar é o link do cliente, protegido pela parte secreta; /afiliado é o portal do afiliado (sessão própria) e /indicacao o link público de indicação
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p)) || pathname.startsWith("/_next") || pathname.startsWith("/brand") || pathname.startsWith("/chat/") || pathname === "/favicon.ico" || pathname === "/afiliado") return NextResponse.next();
  const token = req.cookies.get("forte_session")?.value;
  if (token) {
    try { const { payload } = await jwtVerify(token, authSecret()); if (!payload.aud && !payload.p) return NextResponse.next(); } catch { /* fallthrough */ }
  }
  if (pathname.startsWith("/api/chat/")) return NextResponse.json({ error: "Sessão expirada. Entre novamente." }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = "/login"; url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|brand|chat/).*)"] };

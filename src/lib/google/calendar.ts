import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, t } from "@/db";
import { APP_TZ, toLocalIso } from "@/lib/tz";

// ─────────────────────────────────────────────────────────────
// Google Agenda — cada usuário conecta a própria conta; sincronização só CRM → Google.
// Variáveis: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (Google Cloud → Google Auth Platform → Clientes)
// Opcional: GOOGLE_REDIRECT_URI (padrão: <origem>/api/google/callback)
// ─────────────────────────────────────────────────────────────

export const GOOGLE_SCOPES = ["openid", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/calendar.events"];

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const redirectUri = (origin: string) => process.env.GOOGLE_REDIRECT_URI || `${origin}/api/google/callback`;

// ── criptografia dos tokens (AES-256-GCM com chave derivada do AUTH_SECRET) ──
const key = () => createHash("sha256").update(`google-tokens:${process.env.AUTH_SECRET || "dev-secret-change-me"}`).digest();
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}
export function decrypt(blob: string) {
  const [v, iv, tag, enc] = blob.split(".");
  if (v !== "v1") throw new Error("Formato de token desconhecido.");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

// ── OAuth ──
export function authUrl(origin: string, state: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(origin), response_type: "code",
    scope: GOOGLE_SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  }).toString();
  return u.toString();
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string; id_token?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }) });
  const j = (await r.json()) as TokenResponse;
  if (!r.ok || j.error) throw new Error(`Google OAuth: ${j.error_description || j.error || r.status}`);
  return j;
}

export async function exchangeCode(code: string, origin: string) {
  const tok = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
  const info = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json() as Promise<{ email?: string }>);
  return { ...tok, email: info.email ?? "" };
}

export async function saveAccount(userId: string, tok: TokenResponse & { email: string }) {
  const existing = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, userId) });
  const refresh = tok.refresh_token ? encrypt(tok.refresh_token) : existing?.refreshToken;
  if (!refresh) throw new Error("O Google não devolveu autorização permanente. Tente conectar novamente.");
  const vals = { email: tok.email, refreshToken: refresh, accessToken: encrypt(tok.access_token), expiresAt: new Date(Date.now() + (tok.expires_in - 60) * 1000), scope: tok.scope ?? null };
  if (existing) await db.update(t.googleAccounts).set(vals).where(eq(t.googleAccounts.id, existing.id));
  else await db.insert(t.googleAccounts).values({ userId, ...vals });
}

export async function getAccount(userId: string) {
  return db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, userId) });
}

type Account = NonNullable<Awaited<ReturnType<typeof getAccount>>>;

async function accessToken(acc: Account) {
  if (acc.accessToken && acc.expiresAt && acc.expiresAt > new Date()) return decrypt(acc.accessToken);
  const tok = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(acc.refreshToken) });
  await db.update(t.googleAccounts).set({ accessToken: encrypt(tok.access_token), expiresAt: new Date(Date.now() + (tok.expires_in - 60) * 1000) }).where(eq(t.googleAccounts.id, acc.id));
  return tok.access_token;
}

export async function disconnectAccount(userId: string) {
  const acc = await getAccount(userId);
  if (!acc) return;
  try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(acc.refreshToken))}`, { method: "POST" }); } catch { /* revogação é melhor-esforço */ }
  await db.delete(t.googleAccounts).where(eq(t.googleAccounts.id, acc.id));
}

// ── Eventos ──
async function gcal(acc: Account, method: string, path: string, body?: unknown) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(acc.calendarId)}/events${path}`, {
    method, headers: { authorization: `Bearer ${await accessToken(acc)}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`Google Agenda ${r.status}: ${(j as { error?: { message?: string } }).error?.message ?? r.statusText}`) as Error & { status?: number }; e.status = r.status; throw e; }
  return j as { id: string; hangoutLink?: string; htmlLink?: string };
}

/**
 * Leva o compromisso do CRM para o Google Agenda do responsável (cria, atualiza ou remove).
 * Nunca lança: falhas ficam em appointments.google_sync_error para não travar o CRM.
 */
export async function syncAppointment(appointmentId: string) {
  if (!googleConfigured()) return;
  const ap = await db.query.appointments.findFirst({ where: eq(t.appointments.id, appointmentId), with: { client: { columns: { name: true } }, lead: { columns: { name: true } } } });
  if (!ap || ap.isDemo) return;
  try {
    // conta usada: a que criou o evento (se ainda existir) ou a do responsável atual
    const ownerAcc = ap.ownerId ? await getAccount(ap.ownerId) : undefined;
    const prevAcc = ap.googleAccountId ? await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.id, ap.googleAccountId) }) : undefined;

    // trocou de responsável (ou foi cancelado): remove da agenda antiga
    const remove = ap.status === "CANCELADO" || !ownerAcc || (prevAcc && prevAcc.id !== ownerAcc.id);
    if (ap.googleEventId && prevAcc && remove) {
      await gcal(prevAcc, "DELETE", `/${encodeURIComponent(ap.googleEventId)}`).catch((e: Error & { status?: number }) => { if (e.status !== 404 && e.status !== 410) throw e; });
      await db.update(t.appointments).set({ googleEventId: null, googleAccountId: null, googleSyncError: null }).where(eq(t.appointments.id, ap.id));
      ap.googleEventId = null;
    }
    if (ap.status === "CANCELADO" || !ownerAcc) return;

    const end = new Date(ap.startAt.getTime() + (ap.durationMin || 60) * 60_000);
    const who = ap.client?.name ?? ap.lead?.name;
    const description = [ap.description, who ? `${ap.client ? "Cliente" : "Lead"}: ${who}` : null, ap.link && !ap.link.includes("meet.google.com") ? `Link: ${ap.link}` : null, "— Criado pelo FORTE CRM"].filter(Boolean).join("\n\n");
    const body: Record<string, unknown> = {
      summary: ap.title, description,
      start: { dateTime: toLocalIso(ap.startAt), timeZone: APP_TZ },
      end: { dateTime: toLocalIso(end), timeZone: APP_TZ },
      extendedProperties: { private: { forteCrmId: ap.id } },
    };
    // Google Meet automático quando o compromisso não tem link próprio
    if (!ap.link) body.conferenceData = { createRequest: { requestId: `forte-${ap.id}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };

    let ev: { id: string; hangoutLink?: string } | null = null;
    if (ap.googleEventId) {
      ev = await gcal(ownerAcc, "PATCH", `/${encodeURIComponent(ap.googleEventId)}?conferenceDataVersion=1`, body).catch((e: Error & { status?: number }) => { if (e.status === 404 || e.status === 410) return null; throw e; });
    }
    if (!ev) ev = await gcal(ownerAcc, "POST", "?conferenceDataVersion=1", body);
    await db.update(t.appointments).set({ googleEventId: ev!.id, googleAccountId: ownerAcc.id, googleSyncError: null, ...(!ap.link && ev!.hangoutLink ? { link: ev!.hangoutLink } : {}) }).where(eq(t.appointments.id, ap.id));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[google] sync", ap.id, msg);
    await db.update(t.appointments).set({ googleSyncError: msg.slice(0, 500) }).where(eq(t.appointments.id, ap.id)).catch(() => null);
  }
}

/** Remove o evento do Google antes de excluir o compromisso do CRM. Nunca lança. */
export async function removeAppointmentEvent(ap: { googleEventId: string | null; googleAccountId: string | null }) {
  if (!ap.googleEventId || !ap.googleAccountId || !googleConfigured()) return;
  try {
    const acc = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.id, ap.googleAccountId) });
    if (acc) await gcal(acc, "DELETE", `/${encodeURIComponent(ap.googleEventId)}`).catch((e: Error & { status?: number }) => { if (e.status !== 404 && e.status !== 410) throw e; });
  } catch (e) { console.error("[google] remover evento", e instanceof Error ? e.message : e); }
}

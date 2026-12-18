import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, t } from "@/db";
import { authSecretString } from "@/lib/secret";

/**
 * Google Agenda — sincronização de mão única (CRM → Google).
 * Cada usuário conecta a própria conta (OAuth). Compromissos do CRM viram eventos na agenda do responsável;
 * quando o compromisso não tem link, o Google gera um link do Meet e ele é gravado no CRM.
 * Falhas nunca impedem salvar no CRM: o erro fica em appointments.google_sync_error.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/calendar/v3";
// drive.file: o CRM só enxerga/edita os arquivos que ele mesmo criou no Drive (backup das pastas dos projetos)
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events", DRIVE_SCOPE];
const APP_TZ = process.env.APP_TZ || "America/Fortaleza";

export const googleRedirectUri = (origin: string) => `${process.env.APP_URL?.replace(/\/$/, "") || origin}/api/google/callback`;
export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// ───────── criptografia dos tokens (AES-256-GCM com chave derivada do AUTH_SECRET) ─────────
const key = () => createHash("sha256").update(`google-tokens:${authSecretString()}`).digest();
export function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}
export function unseal(sealed: string) {
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== "v1") throw new Error("Formato de token inválido");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

// ───────── OAuth ─────────
export function authUrl(redirectUri: string, state: string) {
  const u = new URL(AUTH_URL);
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri, response_type: "code",
    scope: GOOGLE_SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  }).toString();
  return u.toString();
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; id_token?: string; scope?: string; error?: string; error_description?: string };
async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }), cache: "no-store" });
  const j = (await r.json()) as TokenResponse;
  if (!r.ok || j.error) throw new Error(j.error_description || j.error || `Google OAuth HTTP ${r.status}`);
  return j;
}

/** Troca o código do callback por tokens e salva a conta do usuário. */
export async function connectAccount(userId: string, code: string, redirectUri: string) {
  const tk = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri });
  if (!tk.scope?.includes("calendar.events")) throw new Error("Permissão de agenda não concedida. Marque a opção do Google Agenda ao autorizar.");
  const existing = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, userId) });
  const refresh = tk.refresh_token ? seal(tk.refresh_token) : existing?.refreshToken;
  if (!refresh) throw new Error("O Google não devolveu um token de atualização. Remova o acesso do FORTE CRM em myaccount.google.com/permissions e conecte de novo.");
  const info = (await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tk.access_token}` }, cache: "no-store" })).json()) as { email?: string };
  const vals = { email: info.email ?? "conta Google", refreshToken: refresh, accessToken: seal(tk.access_token), expiresAt: new Date(Date.now() + (tk.expires_in - 60) * 1000), lastError: null };
  if (existing) await db.update(t.googleAccounts).set(vals).where(eq(t.googleAccounts.userId, userId));
  else await db.insert(t.googleAccounts).values({ userId, ...vals });
  return vals.email;
}

export async function disconnectAccount(userId: string) {
  const acc = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, userId) });
  if (!acc) return;
  try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(unseal(acc.refreshToken))}`, { method: "POST" }); } catch { /* revogação é melhor-esforço */ }
  await db.delete(t.googleAccounts).where(eq(t.googleAccounts.userId, userId));
  // os eventos continuam na agenda do Google; o CRM só deixa de controlá-los
  await db.update(t.appointments).set({ googleEventId: null, googleUserId: null, googleSyncError: null }).where(eq(t.appointments.googleUserId, userId));
}

export class NotConnected extends Error {}
export async function accessToken(userId: string) {
  const acc = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, userId) });
  if (!acc) throw new NotConnected();
  if (acc.accessToken && acc.expiresAt && acc.expiresAt.getTime() > Date.now()) return { token: unseal(acc.accessToken), calendarId: acc.calendarId };
  try {
    const tk = await tokenRequest({ refresh_token: unseal(acc.refreshToken), grant_type: "refresh_token" });
    await db.update(t.googleAccounts).set({ accessToken: seal(tk.access_token), expiresAt: new Date(Date.now() + (tk.expires_in - 60) * 1000), lastError: null }).where(eq(t.googleAccounts.userId, userId));
    return { token: tk.access_token, calendarId: acc.calendarId };
  } catch (e) {
    await db.update(t.googleAccounts).set({ lastError: `Reconecte sua conta Google: ${(e as Error).message}` }).where(eq(t.googleAccounts.userId, userId));
    throw e;
  }
}

async function gcal(userId: string, method: string, path: string, body?: unknown) {
  const { token, calendarId } = await accessToken(userId);
  const r = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const err = new Error((j as { error?: { message?: string } }).error?.message || `Google Agenda HTTP ${r.status}`) as Error & { status?: number }; err.status = r.status; throw err; }
  return j as { id: string; hangoutLink?: string; status?: string };
}

// ───────── Sincronização ─────────
const STATUS_TAG: Record<string, string> = { REALIZADO: "✔ ", NAO_COMPARECEU: "✖ Não compareceu — " };

async function buildEvent(apId: string) {
  const ap = await db.query.appointments.findFirst({ where: eq(t.appointments.id, apId), with: { type: true, client: true, lead: true } });
  if (!ap) return null;
  const contact = ap.client?.name ?? ap.lead?.name;
  const desc = [ap.description, contact ? `${ap.client ? "Cliente" : "Lead"}: ${contact}` : null, ap.type ? `Tipo: ${ap.type.name}` : null, ap.link && !/meet\.google\.com/.test(ap.link) ? `Link: ${ap.link}` : null, "— Criado pelo FORTE CRM"].filter(Boolean).join("\n");
  const end = new Date(ap.startAt.getTime() + (ap.durationMin || 60) * 60_000);
  const event: Record<string, unknown> = {
    summary: `${STATUS_TAG[ap.status] ?? ""}${ap.title}`,
    description: desc,
    start: { dateTime: ap.startAt.toISOString(), timeZone: APP_TZ },
    end: { dateTime: end.toISOString(), timeZone: APP_TZ },
    location: ap.link ?? undefined,
    extendedProperties: { private: { forteCrmId: ap.id } },
    reminders: { useDefault: true },
  };
  return { ap, event };
}

async function deleteEvent(googleUserId: string, eventId: string) {
  try { await gcal(googleUserId, "DELETE", `/events/${encodeURIComponent(eventId)}`); }
  catch (e) { const s = (e as { status?: number }).status; if (s !== 404 && s !== 410 && !(e instanceof NotConnected)) throw e; }
}

/** Cria/atualiza/remove o evento do Google para refletir o compromisso. Nunca lança erro. */
export async function syncAppointment(apId: string): Promise<void> {
  if (!googleConfigured()) return;
  let built: Awaited<ReturnType<typeof buildEvent>> = null;
  try {
    built = await buildEvent(apId);
    if (!built) return;
    const { ap, event } = built;
    if (ap.isDemo) return;

    // responsável mudou (ou foi cancelado): remove da agenda antiga
    const target = ap.status === "CANCELADO" ? null : ap.ownerId;
    if (ap.googleEventId && ap.googleUserId && ap.googleUserId !== target) {
      await deleteEvent(ap.googleUserId, ap.googleEventId);
      await db.update(t.appointments).set({ googleEventId: null, googleUserId: null, googleSyncError: null }).where(eq(t.appointments.id, ap.id));
      ap.googleEventId = null; ap.googleUserId = null;
    }
    if (!target) return;
    const connected = await db.query.googleAccounts.findFirst({ where: eq(t.googleAccounts.userId, target), columns: { userId: true } });
    if (!connected) { if (ap.googleSyncError) await db.update(t.appointments).set({ googleSyncError: null }).where(eq(t.appointments.id, ap.id)); return; }

    const wantsMeet = !ap.link;
    let res: Awaited<ReturnType<typeof gcal>> = null;
    if (ap.googleEventId) {
      try {
        if (wantsMeet) event.conferenceData = { createRequest: { requestId: `forte-${ap.id}-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };
        res = await gcal(target, "PATCH", `/events/${encodeURIComponent(ap.googleEventId)}?conferenceDataVersion=1&sendUpdates=none`, event);
      } catch (e) {
        const s = (e as { status?: number }).status;
        if (s !== 404 && s !== 410) throw e;
        ap.googleEventId = null; // apagado no Google → recria
      }
    }
    if (!ap.googleEventId) {
      if (wantsMeet) event.conferenceData = { createRequest: { requestId: `forte-${ap.id}-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };
      res = await gcal(target, "POST", `/events?conferenceDataVersion=1&sendUpdates=none`, event);
    }
    await db.update(t.appointments).set({
      googleEventId: res?.id ?? ap.googleEventId, googleUserId: target, googleSyncError: null,
      ...(wantsMeet && res?.hangoutLink ? { link: res.hangoutLink } : {}),
    }).where(eq(t.appointments.id, ap.id));
  } catch (e) {
    if (e instanceof NotConnected) return;
    console.error("[google-agenda] sync", apId, e);
    try { await db.update(t.appointments).set({ googleSyncError: String((e as Error).message).slice(0, 300) }).where(eq(t.appointments.id, apId)); } catch { /* ignora */ }
  }
}

export async function syncAppointments(ids: string[]) { for (const id of ids) await syncAppointment(id); }

/** Chamar ANTES de excluir o compromisso do banco. */
export async function removeAppointmentEvent(ap: { googleEventId: string | null; googleUserId: string | null }) {
  if (!googleConfigured() || !ap.googleEventId || !ap.googleUserId) return;
  try { await deleteEvent(ap.googleUserId, ap.googleEventId); } catch (e) { console.error("[google-agenda] delete", e); }
}

/** Após conectar: envia os compromissos futuros (agendados) do usuário. */
export async function backfillUser(userId: string, limit = 100) {
  const rows = await db.select({ id: t.appointments.id }).from(t.appointments)
    .where(and(eq(t.appointments.ownerId, userId), inArray(t.appointments.status, ["AGENDADO"]), gte(t.appointments.startAt, new Date()), eq(t.appointments.isDemo, false)))
    .orderBy(t.appointments.startAt).limit(limit);
  await syncAppointments(rows.map((r) => r.id));
  return rows.length;
}

// ───────── Leitura de horários ocupados (página pública /agendar) ─────────
type GEvent = { status?: string; transparency?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } };

/**
 * Intervalos ocupados na agenda Google do usuário entre `from` e `to`.
 * Usa events.list (o escopo calendar.events já concedido permite leitura), ignorando eventos cancelados
 * e marcados como "Disponível" (transparent). Eventos de dia inteiro ocupados bloqueiam o dia todo.
 * Devolve null quando o Google não está configurado/conectado ou falha: quem chama decide o que fazer.
 */
export async function listBusy(userId: string, from: Date, to: Date): Promise<{ start: Date; end: Date }[] | null> {
  if (!googleConfigured()) return null;
  try {
    const out: { start: Date; end: Date }[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 5; page++) {
      const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250", fields: "nextPageToken,items(status,transparency,start,end)" });
      if (pageToken) q.set("pageToken", pageToken);
      const r = (await gcal(userId, "GET", `/events?${q}`)) as unknown as { items?: GEvent[]; nextPageToken?: string } | null;
      for (const e of r?.items ?? []) {
        if (e.status === "cancelled" || e.transparency === "transparent") continue;
        const s = e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T00:00:00-03:00` : null);
        const f = e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00-03:00` : null);
        if (s && f) out.push({ start: new Date(s), end: new Date(f) });
      }
      pageToken = r?.nextPageToken;
      if (!pageToken) break;
    }
    return out;
  } catch (e) {
    if (!(e instanceof NotConnected)) console.error("[google-agenda] busy", e);
    return null;
  }
}

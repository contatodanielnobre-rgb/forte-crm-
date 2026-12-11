import "server-only";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/** Trava contra adivinhação de senha: 5 erros seguidos no mesmo e-mail bloqueiam por 15 min;
 *  30 erros do mesmo endereço de internet em 15 min também bloqueiam. Tabela criada em migrations-extra/0002_login_attempts.sql. */
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 30;
const WINDOW_MIN = 15;

export const LOCK_MESSAGE = `Muitas tentativas erradas. Por segurança, o acesso foi bloqueado por ${WINDOW_MIN} minutos. Tente de novo mais tarde.`;

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "desconhecido").trim();
}

function keys(scope: "team" | "affiliate", email: string, ip: string) {
  return { emailKey: `${scope}:email:${email.toLowerCase().trim()}`, ipKey: `${scope}:ip:${ip}` };
}

async function isLocked(key: string, max: number) {
  const rows = await db.execute(sql`select count from login_attempts where key = ${key} and first_at > now() - make_interval(mins => ${WINDOW_MIN})`);
  const r = rows[0] as { count?: number } | undefined;
  return !!r && Number(r.count) >= max;
}

/** Retorna true se este login deve ser recusado sem nem conferir a senha. */
export async function loginBlocked(scope: "team" | "affiliate", email: string) {
  const { emailKey, ipKey } = keys(scope, email, await clientIp());
  return (await isLocked(emailKey, MAX_PER_EMAIL)) || (await isLocked(ipKey, MAX_PER_IP));
}

export async function registerLoginFailure(scope: "team" | "affiliate", email: string) {
  const { emailKey, ipKey } = keys(scope, email, await clientIp());
  for (const key of [emailKey, ipKey]) {
    await db.execute(sql`insert into login_attempts (key, count, first_at) values (${key}, 1, now())
      on conflict (key) do update set
        count = case when login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then login_attempts.count + 1 else 1 end,
        first_at = case when login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then login_attempts.first_at else now() end`);
  }
}

export async function clearLoginFailures(scope: "team" | "affiliate", email: string) {
  const { emailKey } = keys(scope, email, "");
  await db.execute(sql`delete from login_attempts where key = ${emailKey}`);
}

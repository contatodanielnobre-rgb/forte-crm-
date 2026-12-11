import "./load-env";
// Aplica as migrações SQL da pasta ./drizzle (uso: npm run db:migrate)
// e depois as da pasta ./migrations-extra (SQL idempotente, cada arquivo uma vez, registrado em extra_migrations).
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
  // Deploys de preview (PRs) usam o mesmo banco de produção: não migrar lá, senão um PR em teste altera o banco real.
  // Para forçar num preview com banco próprio: MIGRATE_ON_PREVIEW=1.
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production" && process.env.MIGRATE_ON_PREVIEW !== "1") {
    console.log(`Migrações puladas (VERCEL_ENV=${process.env.VERCEL_ENV}). Só o deploy de produção migra o banco.`);
    return;
  }
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
  const db = drizzle(sql);
  await migrate(db, { migrationsFolder: "./drizzle" });

  const dir = path.resolve("migrations-extra");
  if (fs.existsSync(dir)) {
    await sql`create table if not exists extra_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await sql`select name from extra_migrations`).map((r) => r.name as string));
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
      if (done.has(f)) continue;
      const text = fs.readFileSync(path.join(dir, f), "utf-8");
      await sql.begin(async (tx) => { await tx.unsafe(text); await tx`insert into extra_migrations (name) values (${f})`; });
      console.log("Migração extra aplicada:", f);
    }
  }
  // FORTE OS: grava/atualiza departamentos e agentes do catálogo (idempotente; não sobrescreve status definidos pelo CEO)
  const { syncOsCatalog } = await import("../src/lib/os/service");
  const osDb = drizzle(sql, { schema: await import("../src/db/schema") });
  console.log("Catálogo Forte OS:", await syncOsCatalog(osDb as never));
  console.log("Migrações aplicadas com sucesso.");
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });

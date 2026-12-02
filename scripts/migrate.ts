import "./load-env";
// Aplica as migrações SQL da pasta ./drizzle (uso: npm run db:migrate)
// e depois as da pasta ./migrations-extra (SQL idempotente, cada arquivo uma vez, registrado em extra_migrations).
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

async function main() {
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
  console.log("Migrações aplicadas com sucesso.");
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });

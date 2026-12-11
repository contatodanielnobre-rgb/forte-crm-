/** Banco de teste: Postgres em memória (PGlite) com TODAS as migrações do CRM aplicadas. Nunca toca o banco real. */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";
import type { OsDb } from "@/lib/os/service";

export async function createTestDb() {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.resolve("drizzle") });
  // 0009 e 0010 existem na pasta mas não no _journal.json (foram aplicadas à mão em produção); aplicamos aqui na mesma ordem.
  const journal = JSON.parse(fs.readFileSync(path.resolve("drizzle/meta/_journal.json"), "utf-8")) as { entries: { tag: string }[] };
  const tagged = new Set(journal.entries.map((e) => e.tag));
  for (const f of fs.readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) {
    if (!tagged.has(f.replace(/\.sql$/, ""))) await client.exec(fs.readFileSync(path.join("drizzle", f), "utf-8").replaceAll("--> statement-breakpoint", ""));
  }
  for (const f of fs.readdirSync("migrations-extra").filter((x) => x.endsWith(".sql")).sort()) await client.exec(fs.readFileSync(path.join("migrations-extra", f), "utf-8"));
  return { db: db as unknown as OsDb, client };
}

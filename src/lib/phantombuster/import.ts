/** Grava prospects vindos do Phantombuster na Prospecção, sem duplicar. Recebe o banco por parâmetro para ser testado com PGlite. */
import { and, eq, inArray } from "drizzle-orm";
import * as s from "@/db/schema";
import type { OsDb } from "@/lib/os/service";
import type { NormalizedProspect } from "./normalize";

export const PHANTOM_SOURCE = "Phantombuster";
export type ImportResult = { received: number; created: number; updated: number; skipped: number };

export async function importToProspects(db: OsDb, items: NormalizedProspect[], opts: { ownerId: string | null; segment: string }): Promise<ImportResult> {
  const res: ImportResult = { received: items.length, created: 0, updated: 0, skipped: 0 };
  // o mesmo perfil pode vir repetido no mesmo lote
  const unique = new Map<string, NormalizedProspect>();
  for (const it of items) if (!unique.has(it.externalId)) unique.set(it.externalId, it); else res.skipped++;
  const list = [...unique.values()];

  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    const existing = await db.select().from(s.prospects).where(and(eq(s.prospects.source, PHANTOM_SOURCE), inArray(s.prospects.externalId, chunk.map((c) => c.externalId))));
    const byId = new Map(existing.map((e) => [e.externalId!, e]));
    for (const it of chunk) {
      const old = byId.get(it.externalId);
      if (old) {
        // só completa o que estava vazio; nunca mexe em status, notas editadas ou responsável
        const patch: Partial<typeof s.prospects.$inferInsert> = {};
        if (!old.phone && it.phone) patch.phone = it.phone;
        if (!old.email && it.email) patch.email = it.email;
        if (!old.website && it.website) { patch.website = it.website; patch.hasWebsite = true; }
        if (!old.city && it.city) patch.city = it.city;
        if (Object.keys(patch).length) { await db.update(s.prospects).set({ ...patch, updatedAt: new Date() }).where(eq(s.prospects.id, old.id)); res.updated++; }
        else res.skipped++;
        continue;
      }
      const inserted = await db.insert(s.prospects).values({
        name: it.name, segment: it.category ?? opts.segment, city: it.city, phone: it.phone, email: it.email, website: it.website,
        hasWebsite: !!it.website, status: "ENCONTRADA", notes: it.notes, ownerId: opts.ownerId,
        source: PHANTOM_SOURCE, externalId: it.externalId, profileUrl: it.profileUrl,
      }).onConflictDoNothing().returning({ id: s.prospects.id });
      if (inserted.length) res.created++; else res.skipped++; // corrida com outra importação ao mesmo tempo
    }
  }
  return res;
}

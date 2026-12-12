/** Phantombuster → Prospecção, com dados FICTÍCIOS em banco de memória. */
import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { createTestDb } from "./helpers/db";
import { normalizePhantomRow, rowsFromResultObject, fileUrlsFromResultObject, canonicalUrl, type NormalizedProspect } from "@/lib/phantombuster/normalize";
import { importToProspects } from "@/lib/phantombuster/import";
import type { OsDb } from "@/lib/os/service";

const insta = { profileUrl: "https://www.instagram.com/lojadecarrosficticia/?hl=pt", username: "lojadecarrosficticia", fullName: "Loja de Carros Fictícia", biography: "Seminovos em Natal", publicEmail: "Contato@Ficticia.local", publicPhoneNumber: "+55 84 99999-0000", businessCategory: "Concessionária", externalUrl: "https://linktr.ee/ficticia", followersCount: 1520 };
const maps = { placeUrl: "https://www.google.com/maps/place/Auto+Teste", title: "Auto Teste Natal", phoneNumber: "(84) 3333-4444", website: "autoteste.local", category: "Revenda de carros", address: "Av. Fictícia, 100, Natal", rating: 4.6, reviewCount: 88, query: "loja de carros natal" };
const linkedin = { linkedinProfileUrl: "https://www.linkedin.com/in/fulano-teste/", firstName: "Fulano", lastName: "Teste", companyName: "Empresa Teste", location: "Natal, RN" };

describe("normalização dos resultados do Phantombuster", () => {
  it("Instagram: nome, telefone, e-mail, perfil; link de bio não conta como site", () => {
    const p = normalizePhantomRow(insta)!;
    expect(p.platform).toBe("Instagram");
    expect(p.name).toBe("Loja de Carros Fictícia");
    expect(p.email).toBe("contato@ficticia.local");
    expect(p.phone).toBe("+55 84 99999-0000");
    expect(p.website).toBeNull();
    expect(p.category).toBe("Concessionária");
    expect(p.externalId).toBe("instagram.com/lojadecarrosficticia");
    expect(p.notes).toContain("@lojadecarrosficticia");
  });
  it("Google Maps e LinkedIn", () => {
    const m = normalizePhantomRow(maps)!;
    expect(m.platform).toBe("Google Maps");
    expect(m.website).toBe("autoteste.local");
    expect(m.notes).toContain("Nota Google: 4.6 (88 avaliações)");
    const l = normalizePhantomRow(linkedin)!;
    expect(l.platform).toBe("LinkedIn");
    expect(l.name).toBe("Fulano Teste");
    expect(l.city).toBe("Natal, RN");
  });
  it("ignora linhas de erro e sem nome; perfil só com username vira URL", () => {
    expect(normalizePhantomRow({ error: "Private profile", profileUrl: "x" })).toBeNull();
    expect(normalizePhantomRow({ phone: "84999990000" })).toBeNull();
    expect(normalizePhantomRow({ username: "@soousuario" })!.profileUrl).toBe("https://www.instagram.com/soousuario/");
  });
  it("lê o resultObject como texto, lista ou objeto com lista; acha links de arquivo", () => {
    expect(rowsFromResultObject(JSON.stringify([insta, maps]))).toHaveLength(2);
    expect(rowsFromResultObject({ results: [insta] })).toHaveLength(1);
    expect(rowsFromResultObject("não é json")).toEqual([]);
    expect(fileUrlsFromResultObject(JSON.stringify({ jsonUrl: "https://cache.phantombooster.com/x/result.json", csvURL: "https://x/result.csv" }))).toEqual(["https://cache.phantombooster.com/x/result.json"]);
    expect(canonicalUrl("HTTPS://www.Instagram.com/abc/?x=1")).toBe("instagram.com/abc");
  });
});

describe("importação na Prospecção", () => {
  let db: OsDb; let ownerId: string;
  beforeAll(async () => {
    ({ db } = await createTestDb());
    const [u] = await db.insert(s.users).values({ name: "Vendedor Teste", email: "v@teste.local", passwordHash: "x", role: "ADMIN" }).returning();
    ownerId = u.id;
  });

  it("cria, não duplica e só completa campos vazios", async () => {
    const items = [insta, maps, linkedin, insta].map((r) => normalizePhantomRow(r)!) as NormalizedProspect[];
    const r1 = await importToProspects(db, items, { ownerId, segment: "Prospecção ativa" });
    expect(r1).toEqual({ received: 4, created: 3, updated: 0, skipped: 1 });

    const rows = await db.select().from(s.prospects);
    expect(rows).toHaveLength(3);
    const ig = rows.find((x) => x.externalId === "instagram.com/lojadecarrosficticia")!;
    expect(ig.status).toBe("ENCONTRADA");
    expect(ig.ownerId).toBe(ownerId);
    expect(ig.source).toBe("Phantombuster");
    expect(ig.segment).toBe("Concessionária");
    expect(rows.find((x) => x.name === "Fulano Teste")!.segment).toBe("Prospecção ativa");
    expect(rows.find((x) => x.name === "Auto Teste Natal")!.hasWebsite).toBe(true);

    // equipe já trabalhou o contato; nova execução traz o mesmo perfil com site novo
    await db.update(s.prospects).set({ status: "ABORDADA", notes: "Liguei, retornar sexta" }).where(eq(s.prospects.id, ig.id));
    const again = normalizePhantomRow({ ...insta, externalUrl: "https://ficticia.local" })!;
    const r2 = await importToProspects(db, [again, normalizePhantomRow(maps)!], { ownerId, segment: "x" });
    expect(r2).toEqual({ received: 2, created: 0, updated: 1, skipped: 1 });
    const [after] = await db.select().from(s.prospects).where(eq(s.prospects.id, ig.id));
    expect(after.status).toBe("ABORDADA");
    expect(after.notes).toBe("Liguei, retornar sexta");
    expect(after.website).toBe("https://ficticia.local");
    expect(after.hasWebsite).toBe(true);
  });
});

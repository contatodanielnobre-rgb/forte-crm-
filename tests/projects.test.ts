import { describe, it, expect, beforeAll } from "vitest";
import { createTestDb } from "./helpers/db";
import * as s from "@/db/schema";
import { ensureProjectStructure, saveProjectDoc, deleteProjectDoc, buildAllProjectFiles, buildProjectFiles, safeDocName, type ProjectsDb } from "@/lib/projects/docs";
import { PROJECT_FOLDERS, projectDirName, safeDirName } from "@/lib/projects/structure";
import { DEFAULT_PERSONALITY, normalizePersonality, personalityPrompt } from "@/lib/claude/personality";

let db: ProjectsDb;
let clientId: string;

beforeAll(async () => {
  db = (await createTestDb()).db as unknown as ProjectsDb;
  const [c] = await db.insert(s.clients).values({ name: "Rotaxpress", company: "Rota Express Ltda", segment: "Logística" }).returning();
  clientId = c.id;
  await db.insert(s.clients).values({ name: "Cliente Demo", isDemo: true });
});

describe("estrutura de pastas do projeto", () => {
  it("tem as 8 subpastas pedidas pelo Daniel", () => {
    expect(PROJECT_FOLDERS.map((f) => f.dir)).toEqual(["canônicos", "critérios", "agenda", "dossiê", "cruzamento relacional", "skills", "encadeamento", "versionamento"]);
  });

  it("cria um README.md preenchido em cada pasta e não duplica ao repetir", async () => {
    await ensureProjectStructure(db, clientId);
    const docs = await ensureProjectStructure(db, clientId);
    expect(docs).toHaveLength(8);
    expect(docs.every((d) => d.name === "README.md" && d.content.includes("Rotaxpress"))).toBe(true);
  });

  it("salvar aumenta a versão e registra no versionamento/historico.md", async () => {
    const d1 = await saveProjectDoc(db, { clientId, folder: "dossie", content: "# Dossiê\nnovo", userName: "Daniel" });
    expect(d1.version).toBe(2);
    const same = await saveProjectDoc(db, { clientId, folder: "dossie", content: "# Dossiê\nnovo", userName: "Daniel" });
    expect(same.version).toBe(2); // sem mudança, sem nova versão
    await saveProjectDoc(db, { clientId, folder: "skills", name: "roteiro janeiro", content: "# Roteiro", userName: "Daniel" });
    const { files } = await buildProjectFiles(db, clientId, "persona");
    const hist = files.find((f) => f.path === "versionamento/historico.md")!;
    expect(hist.content).toContain("| dossiê | README.md | 2 | Daniel |");
    expect(hist.content).toContain("| skills | roteiro-janeiro.md | 1 | Daniel |");
  });

  it("não deixa editar o histórico nem excluir o README", async () => {
    await expect(saveProjectDoc(db, { clientId, folder: "versionamento", name: "historico.md", content: "x" })).rejects.toThrow();
    await expect(deleteProjectDoc(db, { clientId, folder: "dossie", name: "README.md" })).rejects.toThrow();
    await expect(saveProjectDoc(db, { clientId, folder: "../etc", content: "x" })).rejects.toThrow("Pasta inválida");
  });

  it("monta os arquivos da pasta local com CLAUDE.md e dados do CRM, sem clientes demo", async () => {
    const { projects, index } = await buildAllProjectFiles(db, "Você é Claude.");
    expect(projects.map((p) => p.dir)).toEqual(["Rotaxpress"]);
    const paths = projects[0].files.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["canônicos/README.md", "critérios/README.md", "cruzamento relacional/README.md", "dossiê/dados-do-crm.md", "agenda/compromissos.md", "skills/roteiro-janeiro.md", "CLAUDE.md"]));
    expect(projects[0].files.find((f) => f.path === "CLAUDE.md")!.content).toContain("Você é Claude.");
    expect(projects[0].files.find((f) => f.path === "dossiê/dados-do-crm.md")!.content).toContain("Rota Express Ltda");
    expect(index).toContain("Rotaxpress");
  });
});

describe("nomes de pasta e arquivo", () => {
  it("remove caracteres proibidos no Windows", () => {
    expect(safeDirName('Dr. Jorge: "Advocacia"/RN.')).toBe("Dr. Jorge Advocacia RN");
    expect(projectDirName({ id: "abc123xyz", name: "Club Fit" }, true)).toBe("Club Fit (abc123)");
    expect(safeDocName("../segredo")).toBe("segredo.md");
  });
});

describe("personalidade do Claude", () => {
  it("usa o padrão quando não há nada salvo e respeita campos apagados", () => {
    expect(normalizePersonality(null)).toEqual(DEFAULT_PERSONALITY);
    const p = normalizePersonality({ name: "", neverDo: "" });
    expect(p.name).toBe("Claude");
    expect(p.neverDo).toBe("");
  });

  it("monta a instrução com e sem identidade", () => {
    const full = personalityPrompt(DEFAULT_PERSONALITY);
    expect(full).toMatch(/^Você é Claude, Head de operações/);
    expect(full).toContain("Bom dia, senhores. Tudo bem com vocês?");
    const shared = personalityPrompt(DEFAULT_PERSONALITY, { identity: false });
    expect(shared).not.toContain("Você é Claude");
    expect(shared).toContain("Regras de aprovação");
  });
});

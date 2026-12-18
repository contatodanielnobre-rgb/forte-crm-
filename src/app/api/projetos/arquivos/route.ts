import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { db } from "@/db";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { buildAllProjectFiles } from "@/lib/projects/docs";
import { claudeSystemPrompt } from "@/lib/claude/personality-store";
import { assertClientAccess } from "@/app/(app)/clientes/actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Arquivos .MD das pastas dos projetos, para gravar na pasta local (C:\Cloudcode\Forte Company).
 * ?cliente=<id> → um projeto · ?cliente=todos → todos os clientes reais.
 * ?formato=json (padrão; usado pelo botão "Gravar na pasta local") ou ?formato=zip (download).
 */
export async function GET(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Faça login." }, { status: 401 });
  const cliente = req.nextUrl.searchParams.get("cliente") ?? "";
  const formato = req.nextUrl.searchParams.get("formato") ?? "json";
  try {
    if (cliente === "todos") { if (!can(user.role, "settings.manage")) throw new Error("Acesso negado."); }
    else { if (!cliente) throw new Error("Informe o cliente."); const { user: u } = await assertClientAccess(cliente, "clients.view"); if (!can(u.role, "clients.manage") && !can(u.role, "journey.manage")) throw new Error("Acesso negado."); }
    const { projects, index } = await buildAllProjectFiles(db as never, await claudeSystemPrompt(), cliente === "todos" ? {} : { clientIds: [cliente] });
    if (!projects.length) throw new Error("Nenhum projeto encontrado.");
    const files = [...(cliente === "todos" ? [{ path: "PROJETOS.md", content: index }] : []), ...projects.flatMap((p) => p.files.map((f) => ({ path: `${p.dir}/${f.path}`, content: f.content })))];
    if (formato === "zip") {
      const zip = new JSZip();
      for (const f of files) zip.file(f.path, f.content);
      const buf = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
      const name = cliente === "todos" ? "Forte Company.zip" : `${projects[0].dir}.zip`;
      return new NextResponse(buf as unknown as BodyInit, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="projeto.zip"; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "no-store" } });
    }
    return NextResponse.json({ files }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

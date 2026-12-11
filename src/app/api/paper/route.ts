/* Paper (paper.design) dentro do CRM: lista os artboards, mostra prévias e importa as artes para as Aprovações.
   Importar NÃO envia nada ao cliente: as artes só entram no rascunho da aprovação, e o link é gerado pela equipe. */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createId } from "@/lib/id";
import { putFile, signedUrls } from "@/lib/approvals/storage";
import { MAX_SLIDES } from "@/lib/approvals/shared";
import { PaperNotConnected, PaperSession, imageSize, paperStatus, textOf } from "@/lib/paper/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const node = z.string().min(1).max(120);
const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("artboards") }),
  z.object({ op: z.literal("previa"), nodeId: node }),
  z.object({ op: z.literal("importar"), nodeIds: z.array(node).min(1).max(MAX_SLIDES) }),
  z.object({ op: z.literal("diagnostico") }),
]);
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host") || !req.headers.get("content-type")?.includes("application/json")) return fail("Origem não permitida.", 403);
  const user = await getSession();
  if (!user) return fail("Sessão expirada. Entre novamente.", 401);
  if (!can(user.role, "approvals.manage")) return fail("Seu perfil não pode usar o Paper no CRM.", 403);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Pedido inválido.");
  const b = p.data;
  if (b.op === "diagnostico" && !can(user.role, "settings.manage")) return fail("Só administradores.", 403);
  if (!(await paperStatus()).connected) return fail(new PaperNotConnected().message, 409);

  try {
    const paper = await PaperSession.open();
    if (b.op === "artboards") return NextResponse.json({ ok: true, artboards: await paper.artboards() });

    if (b.op === "previa") {
      const img = await paper.image(b.nodeId, 1);
      if (!img) return fail("O Paper não devolveu a prévia deste artboard.");
      return NextResponse.json({ ok: true, url: `data:${img.mimeType};base64,${img.data.toString("base64")}` }, { headers: { "Cache-Control": "private, max-age=120" } });
    }

    if (b.op === "importar") {
      const files: { nodeId: string; path: string; width: number; height: number; url: string }[] = [];
      for (const nodeId of b.nodeIds) {
        const img = await paper.image(nodeId, 2);
        const ext = img && EXT[img.mimeType];
        if (!img || !ext) return fail(`Não consegui exportar o artboard ${nodeId} do Paper.`);
        const size = imageSize(img.data);
        if (!size) return fail(`A imagem do artboard ${nodeId} veio num formato que não reconheci.`);
        if (img.data.length > 20 * 1024 * 1024) return fail(`O artboard ${nodeId} passou de 20 MB.`);
        const path = `envios/${createId(24)}.${ext}`;
        await putFile(path, img.data, img.mimeType);
        files.push({ nodeId, path, ...size, url: "" });
      }
      const urls = await signedUrls(files.map((f) => f.path), 3600);
      return NextResponse.json({ ok: true, files: files.map((f) => ({ ...f, url: urls.get(f.path) ?? "" })) });
    }

    // diagnóstico: o que o servidor do Paper oferece e como responde (para ajustar a integração)
    const tools = await paper.listTools();
    const info = await paper.raw("get_basic_info").then(textOf).catch((e) => `erro: ${(e as Error).message}`);
    return NextResponse.json({ ok: true, tools: tools.map((x) => ({ name: x.name, params: Object.keys(x.inputSchema?.properties ?? {}) })), info: info.slice(0, 4000), artboards: await paper.artboards().catch(() => []) });
  } catch (e) {
    console.error("[paper]", b.op, e);
    if (e instanceof PaperNotConnected) return fail(e.message, 409);
    return fail(e instanceof Error ? e.message : "O Paper não respondeu.", 502);
  }
}

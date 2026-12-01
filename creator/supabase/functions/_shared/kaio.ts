// SOMENTE NO SERVIDOR. Kaio: o formato das ferramentas que a IA pode chamar e a limpeza do que ela devolve.
import { sanitizePiece, type StudioPiece } from "./studio.ts";

export const clip = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
// deno-lint-ignore no-explicit-any
export type Row = Record<string, any>;
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Row;
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- preço da IA (US$ por milhão de tokens) ----------
const PRICES: Record<string, { input: number; cached: number; output: number }> = { "gpt-6-luna": { input: 0.125, cached: 0.01, output: 0.5 } };
export const TRANSCRIBE_USD_MIN = 0.003;
export function usageCost(model: string, u: Row | undefined) {
  const p = PRICES[model] ?? { input: 0.25, cached: 0.05, output: 2 };
  const input = Number(u?.input_tokens ?? 0), cached = Math.min(input, Number(u?.input_tokens_details?.cached_tokens ?? 0)), output = Number(u?.output_tokens ?? 0);
  return ((input - cached) * p.input + cached * p.cached + output * p.output) / 1e6;
}

// ---------- ferramentas ----------
const S = (description: string) => ({ type: "string", description });
const A = (items: unknown, description: string) => ({ type: "array", items, description });
const O = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const T = (name: string, description: string, parameters: unknown) => ({ type: "function", name, description, parameters, strict: false });
const CREATION_KINDS = ["ads", "thumb", "carousel", "static", "logo", "layout", "studio"];

const PIECE = O({
  tipo: { type: "string", enum: ["ad", "static", "carousel", "thumb", "logo", "photo"] }, formato: { type: "string", enum: ["4:5", "9:16", "1:1", "1.91:1", "16:9"] },
  qualidade: { type: "string", enum: ["draft", "low", "medium", "high", "4k"] }, nome: S("nome curto da peça"),
  headline: S(""), sub: S(""), price: S(""), badge: S(""), cta: S(""), bullets: A(S(""), ""), layout: S("inglês"), typography: S("inglês"),
  fonts: A(O({ family: S(""), weight: { type: "number" } }), "fontes citadas"), ref_mode: { type: "string", enum: ["identity", "style", "layout"] },
  scene: S("inglês"), composition: S("inglês"), background: S("inglês"), people: S("inglês"), notes: S("inglês"),
  usar_logo: { type: "boolean" }, logo_arquivo: S("nome @ da imagem anexada que É a logo, se a pessoa mandou uma"), refs: A(S(""), "nomes @ das imagens do chat que vão para o gerador"), personagens: A(S(""), "ids de personagens salvos"), ajustar: S("nome da arte a editar, ex.: arte-2"),
}, ["tipo", "formato", "nome"]);

export const TOOLS = [
  T("abrir_skill", "Abre as skills do cérebro pelo id do índice (até 5 de uma vez).", O({ ids: A(S(""), "ids") }, ["ids"])),
  T("ver_pastas", "Lista as agências e as empresas da pessoa (quem é de quem) e quantas criações há em cada pasta.", O({})),
  T("ver_criacoes", "Lista criações, das mais novas para as antigas.", O({ pasta_id: S("opcional"), tipo: { type: "string", enum: CREATION_KINDS }, busca: S("parte do nome") })),
  T("ver_criacao", "Abre uma criação: o que foi respondido, textos e até 3 imagens dela para você olhar.", O({ tipo: { type: "string", enum: CREATION_KINDS }, id: S("id") }, ["tipo", "id"])),
  T("ver_arquivo", "Relê ou olha de novo um arquivo desta conversa ou uma arte gerada nela, pelo nome @ (imagem-1, pdf-1, arte-2…).", O({ nome: S("") }, ["nome"])),
  T("ver_pessoas_e_fontes", "Personagens/pessoas, objetos, logo e fontes cadastrados em uma pasta.", O({ pasta_id: S("vazio = pasta atual") })),
  T("ver_conta", "Plano, créditos, preço de cada qualidade de imagem e uso do limite.", O({})),
  T("buscar_conversas", "Procura nas conversas antigas por assunto.", O({ texto: S("") }, ["texto"])),
  T("criar_pasta", "Cria uma empresa ou uma agência nova.", O({ nome: S(""), ramo: S(""), tipo: { type: "string", enum: ["empresa", "agencia"] }, agencia_id: S("só para empresa: id da agência em que ela entra") }, ["nome"])),
  T("renomear", "Troca o nome de uma pasta ou de uma criação.", O({ tipo: { type: "string", enum: ["pasta", ...CREATION_KINDS, "conversa"] }, id: S(""), nome: S("novo nome") }, ["tipo", "id", "nome"])),
  T("mover", "Move criações (com o histórico delas) para outra pasta.", O({ itens: A(O({ tipo: { type: "string", enum: ["ads", "thumb", "carousel", "static", "logo", "layout"] }, id: S("") }, ["tipo", "id"]), ""), destino_id: S("id da pasta") }, ["itens", "destino_id"])),
  T("responder", "Fala com a pessoa. É sempre a última chamada.", O({
    mensagens: A(S("uma bolha curta"), "1 a 5 bolhas"),
    formulario: O({ titulo: S(""), campos: A(O({ id: S(""), rotulo: S(""), tipo: { type: "string", enum: ["texto", "texto_longo", "escolha", "varias", "fonte", "personagem", "imagem", "pasta"] }, opcoes: A(S(""), ""), dica: S(""), obrigatorio: { type: "boolean" } }, ["id", "rotulo", "tipo"]), "") }, ["campos"]),
    proposta: O({ titulo: S(""), resumo: S("em português: o pedido, para o gerador"), pasta_id: S("id da empresa (ou da agência, só em post da agência ou arte avulsa)"), post_da_agencia: { type: "boolean", description: "só quando pasta_id é uma agência: true = post da própria agência; false = arte avulsa, sem identidade" }, pecas: A(PIECE, "") }, ["titulo", "pecas"]),
    documentos: A(O({ titulo: S(""), tipo: { type: "string", enum: ["roteiro", "prompt", "legenda", "texto"] }, conteudo: S("texto completo, com markdown simples") }, ["titulo", "conteudo"]), ""),
    aprovacao: O({ titulo: S(""), cliente: S(""), artes: A(O({ tipo: S("ads, thumb, carousel, static, logo, layout, studio ou arte"), id: S("id da criação, ou nome da arte do chat") }, ["tipo", "id"]), "") }, ["titulo", "artes"]),
    botoes: A(O({ rotulo: S(""), rota: S("rota interna da plataforma") }, ["rotulo", "rota"]), ""),
    sugestoes: A(S(""), "até 4 próximos passos"),
    lembrar: A(O({ tipo: { type: "string", enum: ["do", "dont", "info"] }, texto: S("") }, ["tipo", "texto"]), ""),
    titulo_conversa: S(""), resumo: S(""),
  }, ["mensagens"])),
];

/** o nome do passo que a pessoa vê enquanto a ferramenta roda */
export const STEP_LABEL: Record<string, string> = {
  abrir_skill: "Consultando o que eu sei sobre isso", ver_pastas: "Olhando as suas pastas", ver_criacoes: "Vendo as suas criações", ver_criacao: "Analisando a criação",
  ver_arquivo: "Olhando o arquivo de novo", ver_pessoas_e_fontes: "Conferindo personagens e fontes", ver_conta: "Conferindo a sua conta", buscar_conversas: "Procurando nas conversas",
  criar_pasta: "Criando a pasta", renomear: "Renomeando", mover: "Movendo para a pasta nova",
};

// ---------- o que volta da IA ----------
const ROUTES = ["/app/inicio", "/app/planos", "/app/ideas", "/app/editor", "/thumbnails", "/anuncios", "/branding", "/logos", "/carrosseis", "/criativos", "/layouts", "/biblioteca", "/datas", "/studios", "/agenda", "/perfil", "/ferramentas"];
export const safeRoute = (v: unknown) => { const r = clip(v, 160); return /^\/[a-z0-9/-]*$/i.test(r) && ROUTES.some((x) => r === x || r.startsWith(x + "/")) ? r : ""; };
const FIELD = ["texto", "texto_longo", "escolha", "varias", "fonte", "personagem", "imagem", "pasta"];
const FORMATS: Record<string, string[]> = { ad: ["4:5", "9:16", "1:1", "1.91:1"], static: ["4:5", "1:1", "9:16"], carousel: ["4:5", "1:1"], thumb: ["16:9"], logo: ["1:1", "4:5", "16:9"], photo: ["4:5", "1:1", "9:16", "16:9", "1.91:1"] };
export const MAX_PIECES = 16;

export interface ProposalPiece { kind: string; format: string; quality: string; name: string; plan: StudioPiece; logo: boolean; logoRef: string; refs: string[]; cast: string[]; adjust: string; label?: string; piece_id?: string }
export interface Answer {
  bubbles: string[]; form: Row | null; proposal: { title: string; brief: string; brand_id: string; agency_post: boolean; pieces: ProposalPiece[] } | null;
  docs: { title: string; type: string; content: string }[]; approval: Row | null; buttons: { label: string; to: string }[]; suggestions: string[];
  remember: { type: "do" | "dont" | "info"; text: string }[]; title: string; summary: string;
}

export function sanitizeAnswer(raw: unknown, o: { allow4k: boolean; known: Set<string> | null }): Answer {
  const r = obj(raw);
  let bubbles = arr(r.mensagens).map((m) => clip(m, 900)).filter(Boolean).slice(0, 6);
  const f = obj(r.formulario);
  const fields = arr(f.campos).map(obj).map((c, i) => ({
    id: clip(c.id, 30).replace(/[^\w-]/g, "") || `c${i}`, label: clip(c.rotulo, 140), type: FIELD.includes(String(c.tipo)) ? String(c.tipo) : "texto",
    options: arr(c.opcoes).map((x) => clip(x, 80)).filter(Boolean).slice(0, 12), hint: clip(c.dica, 140), required: c.obrigatorio === true,
  })).filter((c) => c.label).slice(0, 10).map((c) => ((c.type === "escolha" || c.type === "varias") && c.options.length < 2 ? { ...c, type: "texto" } : c));
  const p = obj(r.proposta);
  const pieces = arr(p.pecas).map(obj).slice(0, MAX_PIECES).map((x, i): ProposalPiece => {
    const kind = Object.hasOwn(FORMATS, String(x.tipo)) ? String(x.tipo) : "static";
    const format = FORMATS[kind].includes(String(x.formato)) ? String(x.formato) : FORMATS[kind][0];
    let quality = ["draft", "low", "medium", "high", "4k"].includes(String(x.qualidade)) ? String(x.qualidade) : "high";
    if (quality === "4k" && !o.allow4k) quality = "high";
    const plan = sanitizePiece({ ...x, title: x.nome });
    return {
      kind, format, quality, name: clip(x.nome, 70) || `Peça ${i + 1}`, plan: { ...plan, title: plan.title || `Peça ${i + 1}` }, logo: x.usar_logo === true, logoRef: clip(x.logo_arquivo, 40).replace(/^@/, "").toLowerCase(),
      refs: arr(x.refs).map((s) => clip(s, 40).replace(/^@/, "").toLowerCase()).filter(Boolean).slice(0, 8),
      cast: arr(x.personagens).map((s) => clip(s, 40)).filter((s) => UUID.test(s)).slice(0, 4), adjust: clip(x.ajustar, 40).replace(/^@/, "").toLowerCase(),
    };
  }).filter((x) => x.plan.headline || x.plan.scene || x.plan.notes || x.plan.layout);
  const docs = arr(r.documentos).map(obj).map((d) => ({ title: clip(d.titulo, 100) || "Documento", type: ["roteiro", "prompt", "legenda", "texto"].includes(String(d.tipo)) ? String(d.tipo) : "texto", content: clip(d.conteudo, 16_000) })).filter((d) => d.content).slice(0, 6);
  const a = obj(r.aprovacao);
  const arts = arr(a.artes).map(obj).map((x) => ({ type: clip(x.tipo, 20), id: clip(x.id, 60) })).filter((x) => x.id).slice(0, 20);
  if (!bubbles.length) bubbles = [pieces.length ? "Montei a proposta aqui embaixo. Posso gerar?" : docs.length ? "Deixei tudo no documento abaixo." : fields.length ? "Me conta só mais isto:" : "Pronto."];
  return {
    bubbles,
    form: fields.length ? { title: clip(f.titulo, 100), fields } : null,
    proposal: pieces.length ? { title: clip(p.titulo, 90) || "Criação", brief: clip(p.resumo, 800), brand_id: UUID.test(String(p.pasta_id)) ? String(p.pasta_id) : "", agency_post: p.post_da_agencia === true, pieces } : null,
    docs, approval: arts.length ? { title: clip(a.titulo, 90) || "Artes para aprovar", client: clip(a.cliente, 90), arts } : null,
    buttons: arr(r.botoes).map(obj).map((b) => ({ label: clip(b.rotulo, 40), to: safeRoute(b.rota) })).filter((b) => b.label && b.to).slice(0, 3),
    suggestions: arr(r.sugestoes).map((s) => clip(s, 90)).filter(Boolean).slice(0, 4),
    remember: arr(r.lembrar).map(obj).map((m) => ({ type: (m.tipo === "dont" ? "dont" : m.tipo === "do" ? "do" : "info") as "do" | "dont" | "info", text: clip(m.texto, 300) })).filter((m) => m.text.length >= 2).slice(0, 6),
    title: clip(r.titulo_conversa, 70), summary: clip(r.resumo, 1800),
  };
}

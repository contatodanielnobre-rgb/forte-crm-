// Agente de ajustes das aprovações. Quando o cliente pede mudança num slide, ele: lê o pedido, abre o estúdio daquele
// carrossel, planeja, cria a nova arte, confere se ficou como pedido (e refaz uma vez se não ficou) e avisa o CRM.
// Cada etapa é uma chamada própria (a função tem tempo limitado); o andamento fica em approval_revisions para a tela.
// Só o CRM chama: a requisição precisa trazer o segredo guardado em settings.agent_secret.
import { files } from "../_shared/files.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { artSystemBlock, chatJson, sanitizeArt, type Art, type ChatUsage } from "../_shared/art.ts";
import { costFromUsage, openaiImage, parseAspect, type ImgRef } from "../_shared/openai-image.ts";
import { watchProviders } from "../_shared/provider-watch.ts";

// deno-lint-ignore no-explicit-any
declare const EdgeRuntime: any;
type Row = Record<string, any>; // deno-lint-ignore no-explicit-any

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ACTIVE = ["FILA", "ANALISANDO", "GERANDO", "CONFERINDO"];
const MAX_TRIES = 2; // artes por pedido: a primeira e uma correção
const MAX_FAILURES = 6; // quedas seguidas antes de desistir (a retomada é sozinha, a cada minuto)
const LOCK_MS = 170_000;

const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
type Db = ReturnType<typeof db>;

const bytesFromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function unseal(stored: string) {
  if (stored.startsWith("plain:")) return stored.slice(6);
  const raw = Deno.env.get("STUDIO_ENC_KEY");
  if (!raw) throw new Error("STUDIO_ENC_KEY ausente: não foi possível ler a chave criptografada.");
  const [, , iv, ct] = stored.split(":");
  const key = await crypto.subtle.importKey("raw", bytesFromB64(raw), "AES-GCM", false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytesFromB64(iv) }, key, bytesFromB64(ct)));
}
async function openai(admin: Db) {
  const [{ data: k }, { data: s }] = await Promise.all([
    admin.from("studio_provider_keys").select("api_key, base_url").eq("provider", "openai").maybeSingle(),
    admin.from("studio_settings").select("text_model, default_model").eq("id", 1).single(),
  ]);
  if (!k) throw new Error("Nenhuma chave da OpenAI salva. Cadastre no Criador, em Modelos e APIs.");
  return { key: await unseal(k.api_key), text: String(s?.text_model ?? "gpt-6-luna"), image: String(s?.default_model ?? "gpt-image-2.6-sunburst") };
}

async function secretOf(admin: Db) {
  const { data } = await admin.from("settings").select("value").eq("key", "agent_secret").maybeSingle();
  return String((data?.value as { secret?: string } | null)?.secret ?? "");
}
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function file(admin: Db, bucket: "aprovacoes" | "studio", path: string): Promise<ImgRef> {
  const { data, error } = await files(admin, bucket).download(path);
  if (error || !data) throw new Error(`Arquivo não encontrado: ${path.split("/").pop()}`);
  const mime = /\.jpe?g$/i.test(path) ? "image/jpeg" : /\.webp$/i.test(path) ? "image/webp" : "image/png";
  return { name: path.split("/").pop() ?? "imagem.png", mime, bytes: new Uint8Array(await data.arrayBuffer()) };
}

/** a IA de visão busca a imagem direto no armazenamento: carregar e converter todos os slides aqui dentro derrubava a função no meio do planejamento */
async function view(admin: Db, bucket: string, path: string, detail: "low" | "high" = "low") {
  const { data, error } = await files(admin, bucket).createSignedUrl(path, 900);
  if (error || !data?.signedUrl) throw new Error(`A arte não existe mais (${path.split("/").pop()}).`);
  return { type: "image_url", image_url: { url: data.signedUrl, detail } };
}

/** grava o passo a passo que a equipe acompanha na tela */
async function step(admin: Db, rev: Row, key: string, state: "doing" | "done" | "error", note = "") {
  const steps = ((rev.steps ?? []) as Row[]).filter((s) => s.key !== key);
  steps.push({ key, state, note: note.slice(0, 700), at: new Date().toISOString() });
  rev.steps = steps;
  await admin.from("approval_revisions").update({ steps, updated_at: new Date().toISOString() }).eq("id", rev.id);
}
async function save(admin: Db, rev: Row, patch: Row) {
  Object.assign(rev, patch);
  const { error } = await admin.from("approval_revisions").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", rev.id);
  if (error) throw new Error(error.message);
}
// preço do modelo de texto não é público no código: estimativa conservadora para a tela (US$ por 1M de tokens)
const textCost = (u: ChatUsage | null) => ((u?.prompt_tokens ?? 0) * 1 + (u?.completion_tokens ?? 0) * 6) / 1_000_000;

interface World {
  slide: Row; approval: Row; siblings: Row[]
  image: Row | null; gen: Row | null; brand: Row | null; base: Row | null
}
async function world(admin: Db, rev: Row): Promise<World> {
  const { data: slide } = await admin.from("approval_slides").select("*").eq("id", rev.slide_id).maybeSingle();
  if (!slide) throw new Error("O slide não existe mais.");
  const [{ data: approval }, { data: siblings }, { data: base }] = await Promise.all([
    admin.from("approvals").select("*").eq("id", rev.approval_id).single(),
    admin.from("approval_slides").select("id, position, path, kind, width, height").eq("approval_id", rev.approval_id).eq("carousel", slide.carousel).order("position"),
    admin.from("studio_brands").select("id, name, skill_doc, is_base").eq("is_base", true).maybeSingle(),
  ]);
  let image: Row | null = null, gen: Row | null = null, brand: Row | null = null;
  if (slide.source_image_id) {
    image = (await admin.from("studio_images").select("*").eq("id", slide.source_image_id).maybeSingle()).data;
    if (image) {
      gen = (await admin.from("studio_generations").select("*").eq("id", image.generation_id).maybeSingle()).data;
      // só as marcas da casa: o ajuste nunca abre material de cliente do Kriar AI
      brand = (await admin.from("studio_brands").select("*").eq("id", image.brand_id).is("owner_id", null).maybeSingle()).data;
      if (!brand) { image = null; gen = null; }
    }
  }
  return { slide, approval: approval!, siblings: (siblings ?? []).filter((s: Row) => s.kind !== "VIDEO"), image, gen, brand, base };
}

const EXTRACT = [
  "Você é diretor de arte. As imagens são os slides de UM carrossel já pronto. Descreva o sistema visual que eles usam, para que um slide refeito continue idêntico em família.",
  "Se houver tons diferentes de destaque entre os slides, escolha o predominante como cor única.",
  'Responda SOMENTE JSON: {"summary":"2 frases em português","accent":"#RRGGBB","palette":[{"hex":"#RRGGBB","role":"fundo|texto|destaque|apoio"}],"fonts":{"title":"","highlight":"","body":""},"layout":"","photo":"","characters":"","rules":[],"slides":[]}',
].join("\n");

/** o estúdio do carrossel: a ficha feita quando ele foi gerado no Criador; sem ela (carrossel antigo ou imagens
 *  enviadas), a ficha é lida dos próprios slides, que são a verdade, e guardada para os próximos ajustes */
async function studioOf(admin: Db, w: World, ai: { key: string; text: string }): Promise<{ art: Art | null; saved: boolean }> {
  if (w.gen) {
    const { data } = await admin.from("studio_art").select("data").eq("generation_id", w.gen.id).maybeSingle();
    if (data?.data) return { art: data.data as Art, saved: true };
  }
  const key = String(w.slide.carousel);
  const cached = async () => (((await admin.from("approvals").select("studio").eq("id", w.approval.id).single()).data?.studio ?? {}) as Record<string, Art>);
  const found = (await cached())[key];
  if (found) return { art: found, saved: false };
  const images = await Promise.all(w.siblings.slice(0, 10).map((s) => view(admin, "aprovacoes", s.path)));
  const { data } = await chatJson({ key: ai.key, model: ai.text, system: EXTRACT, parts: images, timeoutMs: 60_000 });
  const art = sanitizeArt(data, []);
  if (!art) return { art, saved: false };
  // outro ajuste do mesmo carrossel pode ter gravado enquanto este lia: vale a primeira ficha, igual para todos
  const all = await cached();
  if (all[key]) return { art: all[key], saved: false };
  await admin.from("approvals").update({ studio: { ...all, [key]: art } }).eq("id", w.approval.id);
  return { art, saved: false };
}

/** a ficha como consulta: informa o padrão sem virar pedido de mudança */
const sheet = (a: Art) => `FICHA DO CARROSSEL (só para consulta; não é pedido de mudança. Se divergir do que os slides mostram, valem os slides):\n${artSystemBlock(a).split("\n").slice(1).join("\n")}`;

const PLANNER = [
  "Você é o diretor de arte da agência Forte Company ajustando UM slide de um carrossel que o cliente reprovou.",
  "O cliente é leigo e escreve pouco: entenda a intenção. Mude APENAS o necessário para atender; todo o resto fica idêntico ao slide atual e o conjunto continua da mesma família dos outros slides.",
  "Nunca mude cor, fonte, tratamento da palavra destacada (não crie caixas nem fundos), posição de texto ou logo se o cliente não reclamou disso. Marque align_style somente quando o pedido for sobre cor, fonte, destaque ou algo fora do padrão dos outros slides.",
  "Se a reclamação só faz sentido comparando com os outros slides (mesma foto ou pessoa repetida, cores de destaque diferentes, fontes diferentes), resolva neste slide alinhando ao padrão do carrossel; para repetição, crie foto, pose, ângulo e enquadramento claramente diferentes.",
  "Marque needs_human somente se for impossível fazer sem informação que não existe (ex.: preço ou dado novo não informado, foto real que o cliente não enviou, logo que não está nas imagens) ou se o pedido for incompreensível.",
  'Responda SOMENTE JSON: {"summary":"o que vai mudar, em 1 ou 2 frases simples em português","changes":["em português"],"preserve":["em português"],"text_now":"texto exato que está na arte","text_new":"texto exato que deve ficar na arte (igual ao atual se o texto não muda)","edit_prompt":"instruções em inglês, detalhadas (120 a 250 palavras), do que mudar e como","use_slides":[2],"new_person":false,"align_style":false,"needs_human":false,"question":"se needs_human, o que falta, em português"}',
].join("\n");

const REVIEWER = [
  "Você é o revisor de qualidade da agência. Compare o slide ANTES com o DEPOIS e diga se o pedido do cliente foi atendido sem estragar o resto.",
  "Seja rigoroso: pedido não atendido, texto com letra errada, faltando ou sobrando, logo deformada, mão ou rosto defeituoso, cor de destaque fora do padrão ou mudanças não pedidas reprovam.",
  "Olhe com atenção a palavra destacada nas duas artes: cor, fonte e se apareceu caixa, faixa ou fundo que não existia. Qualquer mudança dessas sem o cliente pedir reprova (meets=false).",
  'Responda SOMENTE JSON: {"meets":true,"score":0,"text_read":"texto lido na arte nova","text_ok":true,"family_ok":true,"problems":["em português"],"verdict":"1 frase simples em português","fix":"se reprovar: instrução em inglês para corrigir na próxima tentativa"}',
].join("\n");

const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => s(x, 300)).filter(Boolean).slice(0, 12) : []);

async function analyze(admin: Db, rev: Row) {
  await save(admin, rev, { status: "ANALISANDO" });
  await step(admin, rev, "pedido", "doing", rev.request);
  const w = await world(admin, rev);
  const ai = await openai(admin);
  await step(admin, rev, "pedido", "done", rev.request);
  await step(admin, rev, "estudio", "doing", w.gen ? "Buscando o roteiro, os prompts, as fontes e as cores deste carrossel." : "Lendo os slides para entender fontes, cores e composição.");
  const began = Date.now();
  const { art, saved } = await studioOf(admin, w, ai);
  const memory = art?.accent ? `cor de destaque ${art.accent}, fontes e composição identificadas` : "";
  await step(admin, rev, "estudio", "done", `${saved ? "Estúdio do carrossel aberto" : w.gen ? "Roteiro do Criador aberto e visual lido dos slides" : "Estúdio montado a partir dos slides"}${memory ? `: ${memory}` : ""}.`);

  // ler o estúdio demorou: o planejamento fica para a próxima chamada, que começa com o tempo inteiro
  if (Date.now() - began > 20_000) return;
  await step(admin, rev, "plano", "doing", "Entendendo o pedido e decidindo o que mudar.");
  const current = await view(admin, "aprovacoes", rev.before_path, "high");
  const others = w.siblings.filter((x) => x.id !== w.slide.id).slice(0, 7);
  const otherViews = await Promise.all(others.map((x) => view(admin, "aprovacoes", x.path)));
  const facts = [
    `Cliente: ${w.approval.client_name}`, `Slide ${w.slide.position} de ${w.siblings.length}${w.slide.carousel_title ? ` — ${w.slide.carousel_title}` : ""}`,
    `PEDIDO DO CLIENTE: """${rev.request}"""`, rev.extra ? `ORIENTAÇÃO DA EQUIPE (tem prioridade): """${rev.extra}"""` : "",
    w.gen ? `Roteiro original:\n${s(w.gen.input_text, 3000)}` : "",
    w.image ? `Texto planejado deste slide: """${s(w.image.slide_text, 900)}"""\nDireção visual original: ${s(w.image.slide_notes, 900)}` : "",
    art ? sheet(art) : "",
  ].filter(Boolean).join("\n\n");
  const { data, usage } = await chatJson({
    key: ai.key, model: ai.text, system: PLANNER, timeoutMs: 120_000,
    parts: [{ type: "text", text: facts }, { type: "text", text: `SLIDE ATUAL (nº ${w.slide.position}):` }, current, ...others.flatMap((x, i) => [{ type: "text", text: `Outro slide, nº ${x.position}:` }, otherViews[i]])],
  });
  const p = (data ?? {}) as Row;
  const plan = { summary: s(p.summary, 600), changes: list(p.changes), preserve: list(p.preserve), text_now: s(p.text_now, 1500), text_new: s(p.text_new, 1500), edit_prompt: s(p.edit_prompt, 3000), use_slides: (Array.isArray(p.use_slides) ? p.use_slides : []).map(Number).filter((n: number) => Number.isInteger(n)).slice(0, 2), new_person: p.new_person === true, align_style: p.align_style === true, needs_human: p.needs_human === true, question: s(p.question, 600) };
  const cost = Number(rev.cost_usd) + textCost(usage);
  if (plan.needs_human || !plan.edit_prompt) {
    await step(admin, rev, "plano", "error", plan.question || "Não consegui entender o que mudar. Alguém da equipe precisa olhar.");
    await save(admin, rev, { plan, cost_usd: cost, status: "HUMANO", error: plan.question || "O pedido precisa de uma pessoa da equipe." });
    return;
  }
  await step(admin, rev, "plano", "done", plan.summary || plan.changes.join("; "));
  await save(admin, rev, { plan, cost_usd: cost, status: "GERANDO", failures: 0 });
}

/** recorta para a proporção do slide (sem a biblioteca, devolve como veio) */
async function fitAspect(bytes: Uint8Array, w: number, h: number) {
  const size = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return b.length > 24 && b[0] === 0x89 ? { w: v.getUint32(16), h: v.getUint32(20) } : null; };
  const have = size(bytes);
  if (!have || !w || !h || Math.abs(have.w / have.h - w / h) < 0.008) return { bytes, size: have };
  try {
    const { Image } = await import("https://deno.land/x/imagescript@1.3.0/mod.ts");
    const img = await Image.decode(bytes);
    const want = w / h; let cw = img.width, ch = img.height;
    if (cw / ch > want) cw = Math.round(ch * want); else ch = Math.round(cw / want);
    const out = img.crop(Math.round((img.width - cw) / 2), Math.round((img.height - ch) / 2), cw, ch);
    return { bytes: await out.encode(), size: { w: out.width, h: out.height } };
  } catch (_) { return { bytes, size: have }; }
}

async function generate(admin: Db, rev: Row) {
  const attempt = Number(rev.attempts) + 1;
  await step(admin, rev, "criar", "doing", attempt > 1 ? "Refazendo com a correção da conferência." : "Gerando o novo slide. Costuma levar de 1 a 2 minutos.");
  const w = await world(admin, rev);
  const ai = await openai(admin);
  const { art } = await studioOf(admin, w, ai);
  const plan = rev.plan as Row;
  const { data: models } = await admin.from("studio_models").select("id, provider, api_model").in("id", [w.gen?.model_id, ai.image].filter(Boolean) as string[]);
  const model = (models ?? []).find((m: Row) => m.id === w.gen?.model_id && m.provider === "openai") ?? (models ?? []).find((m: Row) => m.id === ai.image && m.provider === "openai");
  const apiModel = String(model?.api_model ?? "gpt-image-2.6-sunburst");

  const current = await file(admin, "aprovacoes", rev.before_path);
  const others = w.siblings.filter((x) => x.id !== w.slide.id);
  const wanted = others.filter((x) => (plan.use_slides as number[]).includes(x.position));
  const anchors = (wanted.length ? wanted : others.slice(0, 1)).slice(0, 2);
  const refs: ImgRef[] = [current, ...await Promise.all(anchors.map((x) => file(admin, "aprovacoes", x.path)))];
  // a mesma pessoa de antes (só o rosto), a menos que o cliente tenha pedido outra
  let faceAt = 0;
  if (!plan.new_person && w.image?.ref_asset_ids?.length) {
    const { data: cast } = await admin.from("studio_assets").select("storage_path, meta").eq("brand_id", w.brand!.id).eq("kind", "character").in("id", w.image.ref_asset_ids).limit(1);
    const face = (cast?.[0]?.meta as { face_path?: string } | null)?.face_path;
    if (face) { refs.push(await file(admin, "studio", face)); faceAt = refs.length; }
  }
  const qa = (rev.qa ?? null) as Row | null;
  const prompt = [
    `You are retouching slide ${w.slide.position} of ${w.siblings.length} of an Instagram carousel for the brand "${w.brand?.name ?? w.approval.client_name}". IMAGE 1 is the current slide. Deliver the corrected version of IMAGE 1 only.`,
    "Apply ONLY the requested changes. Everything not listed stays identical: layout, grid, margins, text positions, typography, colours, highlighted-word treatment (never add boxes or backgrounds), logo, signature, background style and image treatment.",
    `Client request (Brazilian Portuguese, verbatim): """${rev.request}"""`,
    rev.extra ? `Team note (takes priority): """${rev.extra}"""` : "",
    `What to change: ${plan.edit_prompt}`,
    (plan.preserve as string[]).length ? `Keep unchanged: ${(plan.preserve as string[]).join("; ")}` : "",
    plan.text_new ? `Text that must appear on the art, written exactly like this in Brazilian Portuguese, with no missing or extra words:\n"""\n${plan.text_new}\n"""` : "",
    art && plan.align_style ? artSystemBlock(art) : "",
    anchors.length ? `IMAGE${anchors.length > 1 ? "S" : ""} 2${anchors.length > 1 ? "-3" : ""}: other slides of the same carousel. Match their family exactly (same accent colour, fonts, realism). Never copy their photo, pose or composition.` : "",
    faceAt ? `IMAGE ${faceAt}: face of the recurring person. Same identity, with a natural new pose when a new photo is needed; do not copy the pose or framing of that picture.` : "",
    plan.new_person ? "The client wants a different person: do not reuse the current person's face; keep wardrobe and setting coherent with the carousel." : "",
    attempt > 1 && qa?.fix ? `The previous attempt was rejected in review. Fix this: ${qa.fix}` : "",
    "No watermark, no extra captions, no distorted letters, no extra fingers. Professional agency finish.",
  ].filter(Boolean).join("\n\n");

  const aspect = w.gen?.aspect ?? (w.slide.width && w.slide.height ? `${w.slide.width}:${w.slide.height}` : "4:5");
  const [aw, ah] = parseAspect(String(aspect));
  const quality = ["low", "medium", "high"].includes(String(w.gen?.quality)) ? String(w.gen!.quality) : "high";
  const out = await openaiImage({ key: ai.key, model: apiModel, prompt, aspect: String(aspect), quality, refs });
  const fit = await fitAspect(out.bytes, aw, ah);
  const path = `${rev.approval_id}/ia-${rev.id}-${attempt}.png`;
  const up = await files(admin, "aprovacoes").upload(path, fit.bytes, { contentType: "image/png", upsert: true });
  if (up.error) throw new Error(`Não consegui guardar a arte: ${up.error.message}`);
  await step(admin, rev, "criar", "done", attempt > 1 ? "Nova tentativa pronta." : "Arte nova pronta.");
  await save(admin, rev, { status: "CONFERINDO", attempts: attempt, result_path: path, result_width: fit.size?.w ?? null, result_height: fit.size?.h ?? null, cost_usd: Number(rev.cost_usd) + (costFromUsage(out.usage) ?? 0), plan: { ...plan, image_prompt: prompt.slice(0, 8000), model: apiModel, quality }, failures: 0 });
}

async function check(admin: Db, rev: Row) {
  await step(admin, rev, "conferir", "doing", "Comparando o antes e o depois com o que o cliente pediu.");
  const w = await world(admin, rev);
  const ai = await openai(admin);
  const plan = rev.plan as Row;
  const [before, after] = await Promise.all([view(admin, "aprovacoes", rev.before_path, "high"), view(admin, "aprovacoes", rev.result_path, "high")]);
  const anchor = w.siblings.find((x) => x.id !== w.slide.id);
  const anchorView = anchor ? await view(admin, "aprovacoes", anchor.path) : null;
  const { data, usage } = await chatJson({
    key: ai.key, model: ai.text, system: REVIEWER, timeoutMs: 90_000,
    parts: [
      { type: "text", text: [`PEDIDO DO CLIENTE: """${rev.request}"""`, rev.extra ? `ORIENTAÇÃO DA EQUIPE: """${rev.extra}"""` : "", `O que devia mudar: ${(plan.changes as string[]).join("; ") || plan.summary}`, plan.text_new ? `Texto que deve estar na arte: """${plan.text_new}"""` : ""].filter(Boolean).join("\n") },
      { type: "text", text: "ANTES:" }, before, { type: "text", text: "DEPOIS:" }, after,
      ...(anchorView ? [{ type: "text", text: "Outro slide do carrossel (padrão da família):" }, anchorView] : []),
    ],
  });
  const r = (data ?? {}) as Row;
  const qa = { meets: r.meets === true, score: Math.max(0, Math.min(10, Number(r.score) || 0)), text_read: s(r.text_read, 1500), text_ok: r.text_ok !== false, family_ok: r.family_ok !== false, problems: list(r.problems), verdict: s(r.verdict, 600), fix: s(r.fix, 1500) };
  const cost = Number(rev.cost_usd) + textCost(usage);
  const passed = qa.meets && qa.text_ok && qa.score >= 7;
  if (passed) {
    await step(admin, rev, "conferir", "done", `${qa.verdict || "Ficou como pedido."} (nota ${qa.score}/10)`);
    await step(admin, rev, "pronto", "done", "Ajuste pronto.");
    await save(admin, rev, { status: "PRONTA", qa, cost_usd: cost, error: null, failures: 0 });
  } else if (Number(rev.attempts) < MAX_TRIES) {
    await step(admin, rev, "conferir", "doing", `Ainda não ficou como pedido: ${qa.problems.join("; ") || qa.verdict}. Vou refazer.`);
    await save(admin, rev, { status: "GERANDO", qa, cost_usd: cost, failures: 0 });
  } else {
    await step(admin, rev, "conferir", "error", `${qa.problems.join("; ") || qa.verdict || "Não ficou como pedido."} (nota ${qa.score}/10)`);
    await save(admin, rev, { status: "HUMANO", qa, cost_usd: cost, error: "A conferência não aprovou o resultado. Olhe antes de enviar.", failures: 0 });
  }
}

/** mensagem curta e sem dados internos para quando o provedor falha */
const explain = (m: string) => /insufficient_quota|credit_balance|billing|exceeded your current quota|spend_limit/i.test(m) ? "A conta da OpenAI está sem saldo. Recarregue e toque em “Tentar de novo”."
  : /invalid_api_key|incorrect api key/i.test(m) ? "A chave da OpenAI foi recusada. Confira em Modelos e APIs."
  : /content_policy|safety|moderation/i.test(m) ? "A OpenAI recusou este pedido pelas regras de conteúdo." : m.replace(/sk-[A-Za-z0-9_-]+/g, "sk-…").slice(0, 300);

async function call(url: string, secret: string, body: unknown) {
  try { return (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-agent-secret": secret }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) })).ok; }
  catch (e) { console.warn("aviso não entregue", e instanceof Error ? e.message : String(e)); return false; }
}

async function work(id: string, secret: string) {
  const admin = db();
  const now = new Date();
  const { data: was } = await admin.from("approval_revisions").select("locked_until").eq("id", id).maybeSingle();
  const { data: rev } = await admin.from("approval_revisions").update({ locked_until: new Date(now.getTime() + LOCK_MS).toISOString() })
    .eq("id", id).in("status", ACTIVE).or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`).select("*").maybeSingle();
  if (!rev) return; // outra chamada já está cuidando, ou não há o que fazer
  const row = rev as Row;
  let wait = 0;
  try {
    // trava vencida = a chamada anterior morreu no meio (tempo esgotado). Conta como falha, para não repetir sem fim.
    if (was?.locked_until) {
      row.failures = Number(row.failures) + 1;
      if (row.failures >= MAX_FAILURES) throw new Error("A etapa demorou demais várias vezes. Toque em “Tentar de novo”.");
      await admin.from("approval_revisions").update({ failures: row.failures }).eq("id", id);
    }
    if (row.status === "FILA" || row.status === "ANALISANDO") await analyze(admin, row);
    else if (row.status === "GERANDO") await generate(admin, row);
    else await check(admin, row);
    await admin.from("approval_revisions").update({ locked_until: null }).eq("id", id);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[ajuste]", id, row.status, message);
    const failures = Number(row.failures) + 1;
    const fatal = failures >= MAX_FAILURES || /sem saldo|insufficient_quota|credit_balance|billing|spend_limit|invalid_api_key|content_policy|moderation|Nenhuma chave|não existe mais/i.test(message);
    const doing = ((row.steps ?? []) as Row[]).find((x) => x.state === "doing")?.key ?? (row.status === "GERANDO" ? "criar" : row.status === "CONFERINDO" ? "conferir" : "plano");
    await step(admin, row, doing, fatal ? "error" : "doing", fatal ? explain(message) : "Deu uma falha passageira; tentando de novo.");
    await admin.from("approval_revisions").update({ failures, locked_until: null, ...(fatal ? { status: "FALHOU", error: explain(message) } : {}), updated_at: new Date().toISOString() }).eq("id", id);
    if (fatal) row.status = "FALHOU"; else wait = 6000;
  }
  const { data: after } = await admin.from("approval_revisions").select("status, callback, approval_id").eq("id", id).maybeSingle();
  if (!after) return;
  if (ACTIVE.includes(after.status)) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    await call(Deno.env.get("AGENT_SELF_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/approval-agent`, secret, { action: "tick", revision_id: id });
  } else if (after.callback) {
    // o aviso de "terminou" é o que libera a reaprovação: insiste se o CRM não responder
    for (let i = 0; i < 3 && !(await call(after.callback, secret, { approval_id: after.approval_id, revision_id: id })); i++) await new Promise((r) => setTimeout(r, 5000));
  }
}

/** confere se a chave responde e se há saldo, gastando quase nada */
async function ping(admin: Db) {
  try {
    const ai = await openai(admin);
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${ai.key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(40_000),
      body: JSON.stringify({ model: ai.text, messages: [{ role: "user", content: "Responda apenas: ok" }], max_completion_tokens: 400 }),
    });
    if (res.ok) return { ok: true, model: ai.text };
    return { ok: false, model: ai.text, error: explain(`${res.status} ${(await res.text()).slice(0, 600)}`) };
  } catch (e) { return { ok: false, error: explain(e instanceof Error ? e.message : String(e)) }; }
}

// o mesmo aviso de "sem saldo" do Criador vale aqui
const watcher = db();
watchProviders({
  down: async (provider, issue) => { await watcher.rpc("kreator_provider_down", { p_provider: provider, p_kind: issue.kind, p_code: issue.code }); },
  up: async (provider, startedAt) => { await watcher.rpc("kreator_provider_up", { p_provider: provider, p_started: startedAt }); },
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  const admin = db();
  const secret = await secretOf(admin);
  if (secret.length < 24 || !same(req.headers.get("x-agent-secret") ?? "", secret)) return json({ error: "Não autorizado" }, 401);
  let body: Row;
  try { body = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  if (body.action === "ping") return json(await ping(admin));
  if (body.action !== "tick" || !/^[a-z0-9]{10,40}$/.test(String(body.revision_id ?? ""))) return json({ error: "Pedido inválido" }, 400);
  const job = work(String(body.revision_id), secret).catch((e) => console.error("[ajuste] fora do esperado", e instanceof Error ? e.message : e));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
  return json({ ok: true }, 202);
});

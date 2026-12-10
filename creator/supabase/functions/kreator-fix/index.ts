// Ajustes da aprovação por link do Kriar AI. Quando o cliente de um designer pede mudança numa arte, a IA lê o pedido
// (texto ou áudio), abre o estúdio daquela arte, planeja, cria a versão nova, confere e entrega. O designer paga os
// créditos de uma imagem só quando a arte passa na conferência. Chamada apenas pelo servidor (segredo em settings).
// É a irmã da approval-agent (usada no Forte CRM), com as tabelas, créditos e avisos do Kriar.
import { files } from "../_shared/files.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { artSystemBlock, chatJson, sanitizeArt, type Art } from "../_shared/art.ts";
import { transcribeAudio } from "../_shared/elements.ts";
import { openaiImage, type ImgRef } from "../_shared/openai-image.ts";
import { watchProviders } from "../_shared/provider-watch.ts";

// deno-lint-ignore no-explicit-any
declare const EdgeRuntime: any;
type Row = Record<string, any>; // deno-lint-ignore no-explicit-any

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ACTIVE = ["FILA", "ANALISANDO", "GERANDO", "CONFERINDO"];
const MAX_TRIES = 2;
const MAX_FAILURES = 6;
const LOCK_MS = 170_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (!k) throw new Error("Nenhuma chave salva");
  return { key: await unseal(k.api_key), text: String(s?.text_model ?? "gpt-6-luna"), image: String(s?.default_model ?? "gpt-image-2.6-sunburst") };
}
async function secretOf(admin: Db) {
  const { data } = await admin.from("settings").select("value").eq("key", "agent_secret").maybeSingle();
  return String((data?.value as { secret?: string } | null)?.secret ?? "");
}
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

const mimeOf = (path: string) => (/\.jpe?g$/i.test(path) ? "image/jpeg" : /\.webp$/i.test(path) ? "image/webp" : "image/png");
async function file(admin: Db, bucket: string, path: string): Promise<ImgRef> {
  const { data, error } = await files(admin, bucket).download(path);
  if (error || !data) throw new Error(`A arte não existe mais (${path.split("/").pop()}).`);
  return { name: path.split("/").pop() ?? "arte.png", mime: mimeOf(path), bytes: new Uint8Array(await data.arrayBuffer()) };
}

/** a IA de visão busca a imagem direto no armazenamento: carregar e converter todos os slides aqui dentro derrubava a função no meio do planejamento */
async function view(admin: Db, bucket: string, path: string, detail: "low" | "high" = "low") {
  const { data, error } = await files(admin, bucket).createSignedUrl(path, 900);
  if (error || !data?.signedUrl) throw new Error(`A arte não existe mais (${path.split("/").pop()}).`);
  return { type: "image_url", image_url: { url: data.signedUrl, detail } };
}

/** largura e altura lidas do próprio arquivo (PNG, JPEG ou WEBP) */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
      i += 2 + v.getUint16(i + 2);
    }
    return null;
  }
  if (b.length > 30 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8 ") return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (kind === "VP8L") { const n = v.getUint32(21, true); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
  }
  return null;
}
/** a proporção pedida ao gerador, a partir da arte original */
function aspectOf(size: { w: number; h: number } | null, fallback: string) {
  if (!size?.w || !size.h) return fallback;
  const known: [string, number][] = [["1:1", 1], ["4:5", 0.8], ["3:4", 0.75], ["2:3", 2 / 3], ["9:16", 0.5625], ["16:9", 16 / 9], ["3:2", 1.5], ["4:3", 4 / 3], ["1.91:1", 1.91]];
  const r = size.w / size.h;
  const hit = known.find(([, k]) => Math.abs(k - r) < 0.02);
  return hit ? hit[0] : `${Math.round(r * 1000)}:1000`;
}

async function step(admin: Db, rev: Row, key: string, state: "doing" | "done" | "error", note = "") {
  const steps = ((rev.steps ?? []) as Row[]).filter((s) => s.key !== key);
  steps.push({ key, state, note: note.slice(0, 600), at: new Date().toISOString() });
  rev.steps = steps;
  await admin.from("kreator_share_revisions").update({ steps, updated_at: new Date().toISOString() }).eq("id", rev.id);
}
async function save(admin: Db, rev: Row, patch: Row) {
  Object.assign(rev, patch);
  const { error } = await admin.from("kreator_share_revisions").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", rev.id);
  if (error) throw new Error(error.message);
}

interface World { item: Row; share: Row; staff: boolean; siblings: Row[]; image: Row | null; gen: Row | null; brand: Row | null }
async function world(admin: Db, rev: Row): Promise<World> {
  const [{ data: item }, { data: share }] = await Promise.all([
    admin.from("kreator_share_items").select("*").eq("id", rev.item_id).maybeSingle(),
    admin.from("kreator_shares").select("*").eq("id", rev.share_id).maybeSingle(),
  ]);
  if (!item || !share) throw new Error("A arte não existe mais.");
  const { data: prof } = await admin.from("profiles").select("role").eq("id", share.owner).maybeSingle();
  const staff = ["admin", "collaborator"].includes(String(prof?.role));
  const { data: items } = await admin.from("kreator_share_items").select("id, bucket, path, source_path, sort").eq("share_id", share.id).order("sort");
  const all = (items ?? []) as Row[];
  let image: Row | null = null, gen: Row | null = null, brand: Row | null = null;
  if (item.source_path) {
    image = (await admin.from("studio_images").select("*").eq("storage_path", item.source_path).limit(1).maybeSingle()).data;
    if (image) {
      brand = (await admin.from("studio_brands").select("id, name, owner_id").eq("id", image.brand_id).maybeSingle()).data;
      // a memória só abre se a marca for de quem criou o link
      if (!brand || !(brand.owner_id === share.owner || (brand.owner_id === null && staff))) { image = null; brand = null; }
      else gen = (await admin.from("studio_generations").select("*").eq("id", image.generation_id).maybeSingle()).data;
    }
  }
  // a família da arte: o mesmo carrossel; sem origem conhecida, as outras artes enviadas no link
  let siblings = all.filter((x) => x.id === item.id);
  if (gen) {
    const sources = all.map((x) => x.source_path).filter(Boolean) as string[];
    const { data: mates } = await admin.from("studio_images").select("storage_path").eq("generation_id", gen.id).in("storage_path", sources.length ? sources : ["-"]);
    const set = new Set((mates ?? []).map((m: Row) => m.storage_path));
    siblings = all.filter((x) => x.id === item.id || set.has(x.source_path));
  } else if (!item.source_path) siblings = all.filter((x) => x.id === item.id || !x.source_path).slice(0, 8);
  return { item, share, staff, siblings, image, gen, brand };
}

const EXTRACT = [
  "Você é diretor de arte. As imagens são artes de um mesmo conjunto (carrossel ou campanha). Descreva o sistema visual que elas usam, para que uma delas refeita continue idêntica em família.",
  "Se houver tons diferentes de destaque, escolha o predominante como cor única.",
  'Responda SOMENTE JSON: {"summary":"","accent":"#RRGGBB","palette":[{"hex":"#RRGGBB","role":"fundo|texto|destaque|apoio"}],"fonts":{"title":"","highlight":"","body":""},"layout":"","photo":"","characters":"","rules":[],"slides":[]}',
].join("\n");

async function studioOf(admin: Db, w: World, ai: { key: string; text: string }): Promise<Art | null> {
  if (w.gen) {
    const { data } = await admin.from("studio_art").select("data").eq("generation_id", w.gen.id).maybeSingle();
    if (data?.data) return data.data as Art;
  }
  const key = w.gen ? String(w.gen.id) : w.item.source_path ? String(w.item.id) : "envio";
  const read = async () => ((await admin.from("kreator_share_studio").select("data").eq("share_id", w.share.id).eq("key", key).maybeSingle()).data?.data ?? null) as Art | null;
  const found = await read();
  if (found) return found;
  const images = await Promise.all(w.siblings.slice(0, 8).map((s) => view(admin, s.bucket, s.path)));
  const { data } = await chatJson({ key: ai.key, model: ai.text, system: EXTRACT, parts: images, timeoutMs: 60_000 });
  const art = sanitizeArt(data, []);
  if (art) await admin.from("kreator_share_studio").upsert({ share_id: w.share.id, key, data: art }, { onConflict: "share_id,key", ignoreDuplicates: true });
  return (await read()) ?? art;
}
const sheet = (a: Art) => `FICHA DO CONJUNTO (só para consulta; não é pedido de mudança. Se divergir do que as artes mostram, valem as artes):\n${artSystemBlock(a).split("\n").slice(1).join("\n")}`;

const PLANNER = [
  "Você é um diretor de arte ajustando UMA arte que o cliente de um designer reprovou.",
  "O cliente é leigo e escreve (ou fala) pouco: entenda a intenção. Mude APENAS o necessário para atender; todo o resto fica idêntico à arte atual e o conjunto continua da mesma família.",
  "Nunca mude cor, fonte, tratamento da palavra destacada (não crie caixas nem fundos), posição de texto ou logo se o cliente não reclamou disso. Marque align_style somente quando o pedido for sobre cor, fonte, destaque ou algo fora do padrão das outras artes.",
  "Se a reclamação só faz sentido comparando com as outras (mesma foto ou pessoa repetida, cores diferentes), resolva nesta arte alinhando ao padrão; para repetição, crie foto, pose, ângulo e enquadramento claramente diferentes.",
  "Marque needs_human somente se for impossível fazer sem informação que não existe (preço ou dado novo não informado, foto real não enviada, logo ausente) ou se o pedido for incompreensível.",
  'Responda SOMENTE JSON: {"summary":"o que vai mudar, em 1 ou 2 frases simples em português, sem citar fichas ou instruções internas","changes":["em português"],"preserve":["em português"],"text_now":"texto exato da arte","text_new":"texto exato que deve ficar (igual ao atual se não muda)","edit_prompt":"instruções em inglês, 120 a 250 palavras, do que mudar e como","use_others":[2],"new_person":false,"align_style":false,"needs_human":false,"question":"se needs_human, o que falta, em português"}',
].join("\n");

const REVIEWER = [
  "Você é o revisor de qualidade. Compare a arte ANTES com a DEPOIS e diga se o pedido do cliente foi atendido sem estragar o resto.",
  "Seja rigoroso: pedido não atendido, texto com letra errada, faltando ou sobrando, logo deformada, mão ou rosto defeituoso ou mudanças não pedidas reprovam.",
  "Olhe com atenção a palavra destacada: cor, fonte e se apareceu caixa, faixa ou fundo que não existia. Mudança dessas sem pedido reprova (meets=false).",
  'Responda SOMENTE JSON: {"meets":true,"score":0,"text_ok":true,"problems":["em português"],"verdict":"1 frase simples em português","fix":"se reprovar: instrução em inglês para a próxima tentativa"}',
].join("\n");

const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => s(x, 300)).filter(Boolean).slice(0, 12) : []);

async function analyze(admin: Db, rev: Row) {
  await save(admin, rev, { status: "ANALISANDO" });
  await step(admin, rev, "pedido", "doing", "Lendo o que o cliente pediu.");
  const w = await world(admin, rev);
  const ai = await openai(admin);
  let request = String(rev.request ?? "").trim();
  if (!request && w.item.audio_path) {
    await step(admin, rev, "pedido", "doing", "Ouvindo o áudio do cliente.");
    const audio = await file(admin, "kreator-share", w.item.audio_path);
    const ext = String(w.item.audio_path).split(".").pop() ?? "webm";
    const mime = ({ m4a: "audio/mp4", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", aac: "audio/aac" } as Record<string, string>)[ext] ?? "audio/webm";
    const heard = await transcribeAudio({ key: ai.key, bytes: audio.bytes, mime });
    request = heard.text.slice(0, 1500);
    if (request) await admin.from("kreator_share_items").update({ transcript: request }).eq("id", w.item.id);
    await save(admin, rev, { request });
  }
  if (!request) {
    await step(admin, rev, "pedido", "error", "Não entendi o áudio. Ouça e escreva o ajuste em “Pedir de novo”.");
    await save(admin, rev, { status: "HUMANO", error: "Não consegui entender o pedido. Escreva o ajuste e peça de novo." });
    return;
  }
  await step(admin, rev, "pedido", "done", request);
  await step(admin, rev, "estudio", "doing", "Abrindo o estúdio desta arte.");
  const began = Date.now();
  const art = await studioOf(admin, w, ai);
  await step(admin, rev, "estudio", "done", w.gen ? "Estúdio aberto: roteiro, cores e fontes desta criação." : "Visual lido das próprias artes: cores, fontes e composição.");

  // ler o estúdio demorou: o planejamento fica para a próxima chamada, que começa com o tempo inteiro
  if (Date.now() - began > 20_000) return;
  await step(admin, rev, "plano", "doing", "Decidindo o que mudar sem mexer no resto.");
  const current = await view(admin, rev.before_bucket, rev.before_path, "high");
  const others = w.siblings.filter((x) => x.id !== w.item.id).slice(0, 6);
  const otherViews = await Promise.all(others.map((x) => view(admin, x.bucket, x.path)));
  const facts = [
    w.brand ? `Marca: ${w.brand.name}` : "", `Título do envio: ${w.share.title}`,
    `PEDIDO DO CLIENTE: """${request}"""`, rev.extra ? `ORIENTAÇÃO DO DESIGNER (tem prioridade): """${rev.extra}"""` : "",
    w.gen ? `Roteiro original:\n${s(w.gen.input_text, 2500)}` : "",
    w.image ? `Texto planejado desta arte: """${s(w.image.slide_text, 900)}"""\nDireção visual: ${s(w.image.slide_notes, 700)}` : "",
    art ? sheet(art) : "",
  ].filter(Boolean).join("\n\n");
  const { data } = await chatJson({
    key: ai.key, model: ai.text, system: PLANNER, timeoutMs: 120_000,
    parts: [{ type: "text", text: facts }, { type: "text", text: "ARTE ATUAL:" }, current, ...others.flatMap((_, i) => [{ type: "text", text: `Outra arte do conjunto, nº ${i + 2}:` }, otherViews[i]])],
  });
  const p = (data ?? {}) as Row;
  const plan = { changes: list(p.changes), preserve: list(p.preserve), text_new: s(p.text_new, 1500), edit_prompt: s(p.edit_prompt, 3000), use_others: (Array.isArray(p.use_others) ? p.use_others : []).map(Number).filter((n: number) => Number.isInteger(n)).slice(0, 2), new_person: p.new_person === true, align_style: p.align_style === true };
  const summary = s(p.summary, 500);
  if (p.needs_human === true || !plan.edit_prompt) {
    const q = s(p.question, 500) || "Preciso de mais informação para ajustar esta arte.";
    await step(admin, rev, "plano", "error", q);
    await save(admin, rev, { plan, summary, status: "HUMANO", error: q });
    return;
  }
  await step(admin, rev, "plano", "done", summary || plan.changes.join("; "));
  await save(admin, rev, { plan, summary, status: "GERANDO", failures: 0 });
}

/** o preço em créditos de um ajuste: o mesmo de uma imagem naquela qualidade */
async function priceOf(admin: Db, quality: string) {
  const { data } = await admin.from("kreator_settings").select("cost_low, cost_medium, cost_high, cost_4k").eq("id", 1).single();
  const p = (data ?? {}) as Row;
  return Number(quality === "4k" ? p.cost_4k : quality === "low" ? p.cost_low : quality === "medium" ? p.cost_medium : p.cost_high) || 250;
}
async function refund(admin: Db, rev: Row) {
  if (!Number(rev.credits)) return;
  await admin.rpc("kreator_refund", { p_user: rev.owner, p_amount: rev.credits, p_action: "share_fix", p_ref: `share_fix:${rev.id}` });
  await save(admin, rev, { credits: 0 });
}

async function fitAspect(bytes: Uint8Array, w: number, h: number) {
  const have = imageSize(bytes);
  if (!have || !w || !h || Math.abs(have.w / have.h - w / h) < 0.008) return bytes;
  try {
    const { Image } = await import("https://deno.land/x/imagescript@1.3.0/mod.ts");
    const img = await Image.decode(bytes);
    const want = w / h; let cw = img.width, ch = img.height;
    if (cw / ch > want) cw = Math.round(ch * want); else ch = Math.round(cw / want);
    return await img.crop(Math.round((img.width - cw) / 2), Math.round((img.height - ch) / 2), cw, ch).encode();
  } catch (_) { return bytes; }
}

async function generate(admin: Db, rev: Row) {
  const attempt = Number(rev.attempts) + 1;
  await step(admin, rev, "criar", "doing", attempt > 1 ? "Refazendo com a correção da conferência." : "Criando a arte nova. Costuma levar de 1 a 2 minutos.");
  const w = await world(admin, rev);
  const ai = await openai(admin);
  let quality = ["low", "medium", "high", "4k"].includes(String(w.gen?.quality)) ? String(w.gen!.quality) : "high";
  if (quality === "4k" && !w.staff) {
    const { data: ent } = await admin.rpc("kreator_entitlements", { p_user: rev.owner });
    if (!(ent?.perms ?? []).includes("4k")) quality = "high";
  }
  // cobra uma vez por ajuste; se não entregar, devolve
  if (!Number(rev.credits) && !w.staff) {
    const price = await priceOf(admin, quality);
    const { error } = await admin.rpc("kreator_spend", { p_user: rev.owner, p_amount: price, p_action: "share_fix", p_ref: `share_fix:${rev.id}` });
    if (error) {
      const why = /insufficient_credits/.test(error.message) ? `Faltam créditos para este ajuste (${price}). Complete e toque em “Tentar de novo”.` : /plan_expired/.test(error.message) ? "Seu plano venceu. Renove para a IA ajustar." : "Não consegui reservar os créditos. Tente de novo.";
      await step(admin, rev, "criar", "error", why);
      await save(admin, rev, { status: "FALHOU", error: why });
      return;
    }
    await save(admin, rev, { credits: price });
  }
  const art = await studioOf(admin, w, ai);
  const plan = rev.plan as Row;
  const { data: models } = await admin.from("studio_models").select("id, provider, api_model, enabled").in("id", [w.gen?.model_id, ai.image].filter(Boolean) as string[]);
  const model = (models ?? []).find((m: Row) => m.id === w.gen?.model_id && m.provider === "openai" && m.enabled) ?? (models ?? []).find((m: Row) => m.id === ai.image && m.provider === "openai");
  const apiModel = String(model?.api_model ?? "gpt-image-2.6-sunburst");

  const current = await file(admin, rev.before_bucket, rev.before_path);
  const size = imageSize(current.bytes);
  const aspect = aspectOf(size, String(w.gen?.aspect ?? "4:5"));
  const others = w.siblings.filter((x) => x.id !== w.item.id);
  const wanted = (plan.use_others as number[]).map((n) => others[n - 2]).filter(Boolean);
  const anchors = (wanted.length ? wanted : others.slice(0, 1)).slice(0, 2);
  const refs: ImgRef[] = [current, ...await Promise.all(anchors.map((x) => file(admin, x.bucket, x.path)))];
  let faceAt = 0;
  if (!plan.new_person && w.image?.ref_asset_ids?.length && w.brand) {
    const { data: cast } = await admin.from("studio_assets").select("meta").eq("brand_id", w.brand.id).eq("kind", "character").in("id", w.image.ref_asset_ids).limit(1);
    const face = (cast?.[0]?.meta as { face_path?: string } | null)?.face_path;
    if (face) { refs.push(await file(admin, "studio", face)); faceAt = refs.length; }
  }
  const prompt = [
    `IMAGE 1 is the current artwork${w.brand ? ` for the brand "${w.brand.name}"` : ""}. Deliver the corrected version of IMAGE 1 only.`,
    "Apply ONLY the requested changes. Everything not listed stays identical: layout, grid, margins, text positions, typography, colours, highlighted-word treatment (never add boxes or backgrounds), logo, signature, background style and image treatment.",
    `Client request (Brazilian Portuguese, verbatim): """${rev.request}"""`,
    rev.extra ? `Designer note (takes priority): """${rev.extra}"""` : "",
    `What to change: ${plan.edit_prompt}`,
    (plan.preserve as string[]).length ? `Keep unchanged: ${(plan.preserve as string[]).join("; ")}` : "",
    plan.text_new ? `Text that must appear on the art, written exactly like this in Brazilian Portuguese, with no missing or extra words:\n"""\n${plan.text_new}\n"""` : "",
    art && plan.align_style ? artSystemBlock(art) : "",
    anchors.length ? `IMAGE${anchors.length > 1 ? "S" : ""} 2${anchors.length > 1 ? "-3" : ""}: other artworks of the same set. Match their family. Never copy their photo, pose or composition.` : "",
    faceAt ? `IMAGE ${faceAt}: face of the recurring person. Same identity, with a natural new pose when a new photo is needed.` : "",
    plan.new_person ? "The client wants a different person: do not reuse the current person's face; keep wardrobe and setting coherent." : "",
    attempt > 1 && (plan.fix as string) ? `The previous attempt was rejected in review. Fix this: ${plan.fix}` : "",
    "No watermark, no extra captions, no distorted letters, no extra fingers. Professional agency finish.",
  ].filter(Boolean).join("\n\n");
  const out = await openaiImage({ key: ai.key, model: apiModel, prompt, aspect, quality, refs });
  const bytes = size ? await fitAspect(out.bytes, size.w, size.h) : out.bytes;
  const path = `${rev.owner}/ajustes/${rev.share_id}/${rev.id}-${attempt}.png`;
  const up = await files(admin, "kreator-share").upload(path, bytes, { contentType: "image/png", upsert: true });
  if (up.error) throw new Error(`Não consegui guardar a arte: ${up.error.message}`);
  await step(admin, rev, "criar", "done", "Arte nova pronta.");
  await save(admin, rev, { status: "CONFERINDO", attempts: attempt, result_path: path, failures: 0 });
}

async function check(admin: Db, rev: Row) {
  await step(admin, rev, "conferir", "doing", "Comparando o antes e o depois com o pedido.");
  const w = await world(admin, rev);
  const ai = await openai(admin);
  const plan = rev.plan as Row;
  const [before, after] = await Promise.all([view(admin, rev.before_bucket, rev.before_path, "high"), view(admin, "kreator-share", rev.result_path, "high")]);
  const anchor = w.siblings.find((x) => x.id !== w.item.id);
  const anchorView = anchor ? await view(admin, anchor.bucket, anchor.path) : null;
  const { data } = await chatJson({
    key: ai.key, model: ai.text, system: REVIEWER, timeoutMs: 90_000,
    parts: [
      { type: "text", text: [`PEDIDO DO CLIENTE: """${rev.request}"""`, rev.extra ? `ORIENTAÇÃO DO DESIGNER: """${rev.extra}"""` : "", `O que devia mudar: ${(plan.changes as string[]).join("; ")}`, plan.text_new ? `Texto que deve estar na arte: """${plan.text_new}"""` : ""].filter(Boolean).join("\n") },
      { type: "text", text: "ANTES:" }, before, { type: "text", text: "DEPOIS:" }, after,
      ...(anchorView ? [{ type: "text", text: "Outra arte do conjunto (padrão):" }, anchorView] : []),
    ],
  });
  const r = (data ?? {}) as Row;
  const score = Math.max(0, Math.min(10, Math.round(Number(r.score) || 0)));
  const problems = list(r.problems), verdict = [s(r.verdict, 400), ...problems].filter(Boolean).join(" · ").slice(0, 900);
  if (r.meets === true && r.text_ok !== false && score >= 7) {
    await step(admin, rev, "conferir", "done", `${s(r.verdict, 300) || "Ficou como pedido."} (nota ${score}/10)`);
    await step(admin, rev, "pronto", "done", "Ajuste pronto.");
    await save(admin, rev, { status: "PRONTA", score, verdict, error: null, failures: 0 });
  } else if (Number(rev.attempts) < MAX_TRIES) {
    await step(admin, rev, "conferir", "doing", `Ainda não ficou como pedido: ${problems.join("; ") || s(r.verdict, 300)}. Vou refazer.`);
    await save(admin, rev, { status: "GERANDO", score, verdict, plan: { ...plan, fix: s(r.fix, 1200) }, failures: 0 });
  } else {
    await step(admin, rev, "conferir", "error", `${problems.join("; ") || "Não ficou como pedido."} (nota ${score}/10)`);
    await save(admin, rev, { status: "HUMANO", score, verdict, error: "A conferência não aprovou. Os créditos voltaram: veja a arte, aceite assim ou peça de novo.", failures: 0 });
  }
}

/** mensagem sem dados internos: o designer nunca vê detalhes do provedor */
const explain = (m: string) => /content_policy|safety|moderation/i.test(m) ? "Este pedido foi recusado pelas regras de conteúdo. Peça de outro jeito."
  : /A arte não existe|demorou demais/i.test(m) ? m.slice(0, 200) : "A criação fez uma pausa do nosso lado. Os créditos voltaram; toque em “Tentar de novo” daqui a pouco.";

/** pede ao kreator-share o e-mail de reaprovação ao cliente */
async function mailAuto(admin: Db, shareId: string) {
  try {
    const { data } = await admin.from("settings").select("value").eq("key", "agent_secret").maybeSingle();
    const res = await fetch(Deno.env.get("KREATOR_SHARE_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/kreator-share`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-agent-secret": String((data?.value as { secret?: string } | null)?.secret ?? "") },
      body: JSON.stringify({ action: "mail_auto", share_id: shareId }), signal: AbortSignal.timeout(30_000),
    });
    return !!(await res.json()).mail?.ok;
  } catch (e) { console.warn("e-mail de reaprovação", e instanceof Error ? e.message : String(e)); return false; }
}

/** quando todos os ajustes da rodada terminam: reenvia sozinho ou avisa o designer */
async function finished(admin: Db, shareId: string) {
  const { data: share } = await admin.from("kreator_shares").select("*").eq("id", shareId).maybeSingle();
  if (!share || !share.responded_at) return;
  const { data: revs } = await admin.from("kreator_share_revisions").select("item_id, status, created_at, error").eq("share_id", shareId).eq("round", share.round).neq("status", "DESCARTADA").order("created_at", { ascending: false });
  const latest = (revs ?? []).filter((r: Row, i: number, all: Row[]) => all.findIndex((x) => x.item_id === r.item_id) === i);
  if (!latest.length || latest.some((r: Row) => ACTIVE.includes(r.status))) return;
  const { data: asked } = await admin.from("kreator_share_items").select("id").eq("share_id", shareId).eq("status", "changes");
  const ready = (asked ?? []).filter((i: Row) => latest.some((r: Row) => r.item_id === i.id && r.status === "PRONTA"));
  const who = share.client_name || "o cliente", link = `/ferramentas/aprovacoes/${shareId}`;
  const notify = (title: string, body: string) => admin.rpc("kreator_notify", { p_audience: "user", p_user: share.owner, p_kind: "news", p_title: title.slice(0, 110), p_body: body.slice(0, 400), p_link: link });
  if (share.auto_resend && ready.length && ready.length === (asked ?? []).length) {
    const { data: sent } = await admin.rpc("kreator_share_resend", { p_share: shareId });
    if (!sent) return;
    const mailed = share.auto_mail && share.client_email ? await mailAuto(admin, shareId) : false;
    await notify(`Reaprovação pronta para ${who}`, mailed ? `A IA ajustou “${share.title}”, reabriu o link e já mandou o e-mail para o cliente.` : `A IA ajustou “${share.title}” e o link já está aberto de novo. Mande o link para o cliente.`);
    return;
  }
  if (ready.length < (asked ?? []).length) await notify("A IA precisa de você", `“${share.title}”: ${latest.find((r: Row) => r.status !== "PRONTA")?.error ?? "confira os ajustes antes de reenviar."}`);
  else await notify("Ajustes prontos para conferir", `“${share.title}”: veja o antes e depois e mande a reaprovação para ${who}.`);
}

async function call(url: string, secret: string, body: unknown) {
  try { await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-agent-secret": secret }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) }); }
  catch (e) { console.warn("aviso não entregue", e instanceof Error ? e.message : String(e)); }
}

async function work(id: string, secret: string) {
  const admin = db();
  const now = new Date();
  const { data: was } = await admin.from("kreator_share_revisions").select("locked_until").eq("id", id).maybeSingle();
  const { data: rev } = await admin.from("kreator_share_revisions").update({ locked_until: new Date(now.getTime() + LOCK_MS).toISOString() })
    .eq("id", id).in("status", ACTIVE).or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`).select("*").maybeSingle();
  if (!rev) return;
  const row = rev as Row;
  let wait = 0;
  try {
    if (was?.locked_until) {
      row.failures = Number(row.failures) + 1;
      if (row.failures >= MAX_FAILURES) throw new Error("A etapa demorou demais várias vezes. Toque em “Tentar de novo”.");
      await admin.from("kreator_share_revisions").update({ failures: row.failures }).eq("id", id);
    }
    if (row.status === "FILA" || row.status === "ANALISANDO") await analyze(admin, row);
    else if (row.status === "GERANDO") await generate(admin, row);
    else await check(admin, row);
    await admin.from("kreator_share_revisions").update({ locked_until: null }).eq("id", id);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[kreator-fix]", id, row.status, message);
    const failures = Number(row.failures) + 1;
    const fatal = failures >= MAX_FAILURES || /insufficient_quota|credit_balance|billing|spend_limit|invalid_api_key|content_policy|moderation|Nenhuma chave|não existe mais/i.test(message);
    const doing = ((row.steps ?? []) as Row[]).find((x) => x.state === "doing")?.key ?? (row.status === "GERANDO" ? "criar" : row.status === "CONFERINDO" ? "conferir" : "plano");
    await step(admin, row, doing, fatal ? "error" : "doing", fatal ? explain(message) : "Deu uma falha passageira; tentando de novo.");
    await admin.from("kreator_share_revisions").update({ failures, locked_until: null, ...(fatal ? { status: "FALHOU", error: explain(message) } : {}), updated_at: new Date().toISOString() }).eq("id", id);
    if (fatal) row.status = "FALHOU"; else wait = 6000;
  }
  const { data: after } = await admin.from("kreator_share_revisions").select("*").eq("id", id).maybeSingle();
  if (!after) return;
  if (ACTIVE.includes(after.status)) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    await call(Deno.env.get("AGENT_SELF_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/kreator-fix`, secret, { action: "tick", revision_id: id });
    return;
  }
  // sem arte entregue, os créditos voltam
  if (after.status === "HUMANO" || after.status === "FALHOU") await refund(admin, after);
  await finished(admin, after.share_id);
}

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
  if (body.action !== "tick" || !UUID.test(String(body.revision_id ?? ""))) return json({ error: "Pedido inválido" }, 400);
  const job = work(String(body.revision_id), secret).catch((e) => console.error("[kreator-fix] fora do esperado", e instanceof Error ? e.message : e));
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
  return json({ ok: true }, 202);
});

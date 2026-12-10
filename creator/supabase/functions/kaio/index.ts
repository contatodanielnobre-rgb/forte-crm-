// Supabase Edge Function: kaio — o agente da Kriar AI.
//   send       recebe a mensagem, responde em segundo plano (passos visíveis na linha da resposta)
//   confirm    a pessoa autorizou uma proposta: prepara as peças (as imagens são geradas por studio-generate, que cobra)
//   video_job / video_done / video_fail   usados só pela VPS (senha própria) para ler vídeos
// Tudo o que mexe na conta usa o login da própria pessoa, então valem as mesmas regras de acesso das telas.
import { files } from "../_shared/files.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { NODES, openNodes, route as routeSkills, systemPrompt, type BrainData } from "../_shared/kaio-brain.ts";
import { STEP_LABEL, TOOLS, TRANSCRIBE_USD_MIN, UUID, clip, sanitizeAnswer, usageCost, type Answer, type ProposalPiece, type Row } from "../_shared/kaio.ts";
import { CODES } from "../_shared/ad-skill.ts";
import { codesIn } from "../_shared/ad-codes.ts";
import { buildKit, emptyKit, fontsInRules, kitSummary, type Kit } from "../_shared/agent-kit.ts";
import { isAgency } from "../_shared/agency-split.ts";
import { transcribeAudio } from "../_shared/elements.ts";
import { copied, publicError, UNAVAILABLE } from "../_shared/guard.ts";
import { issueInMessage, watchProviders } from "../_shared/provider-watch.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-kaio-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Fail extends Error { constructor(m: string, public status = 400, public code?: string) { super(m); } }
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
const background = (p: Promise<unknown>) => { if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(p); };

interface Ctx { url: string; anon: string; auth: string; admin: SupabaseClient; me: SupabaseClient; userId: string; customer: boolean }

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function b64(u8: Uint8Array) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
async function open(stored: string) {
  if (stored.startsWith("plain:")) return stored.slice(6);
  const raw = Deno.env.get("STUDIO_ENC_KEY");
  if (!raw) throw new Fail("STUDIO_ENC_KEY ausente.", 500);
  const [, , iv, ct] = stored.split(":");
  const key = await crypto.subtle.importKey("raw", b64ToBytes(raw), "AES-GCM", false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(iv) }, key, b64ToBytes(ct)));
}
async function openaiKey(admin: SupabaseClient) {
  const { data } = await admin.from("studio_provider_keys").select("api_key").eq("provider", "openai").maybeSingle();
  if (!data) throw new Fail("Nenhuma chave de IA cadastrada.", 500);
  return await open(data.api_key);
}

let watching = false;
function watch(admin: SupabaseClient) {
  if (watching) return; watching = true;
  watchProviders({
    down: async (provider, issue) => { const { error } = await admin.rpc("kreator_provider_down", { p_provider: provider, p_kind: issue.kind, p_code: issue.code }); if (error) console.warn("aviso de API", error.message); },
    up: async (provider, startedAt) => { await admin.rpc("kreator_provider_up", { p_provider: provider, p_started: startedAt }); },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  let customer = true;
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    watch(admin);
    const raw = await req.text();
    if (raw.length > 120_000) throw new Fail("Pedido grande demais.", 413);
    const body = JSON.parse(raw || "{}") as Row;
    const action = String(body.action ?? "");
    const worker = req.headers.get("x-kaio-worker");
    if (worker !== null) {
      const { data: st } = await admin.from("settings").select("value").eq("key", "kaio_worker").maybeSingle();
      const real = String((st?.value as Row | null)?.secret ?? "");
      if (real.length < 32 || worker !== real) throw new Fail("Não autorizado", 401);
      if (action === "video_job") return json(await videoJob(admin, body));
      if (action === "video_done") return json(await videoDone(admin, body));
      if (action === "video_fail") return json(await videoFail(admin, body));
      throw new Fail("Ação não permitida.", 403);
    }
    const auth = req.headers.get("Authorization") ?? "";
    const me = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: who } = await me.auth.getUser();
    if (!who?.user) throw new Fail("Entre na sua conta de novo.", 401);
    const { data: prof } = await admin.from("profiles").select("role, active").eq("id", who.user.id).single();
    if (!prof?.active || !["admin", "collaborator", "customer"].includes(prof.role)) throw new Fail("Sem permissão", 403);
    customer = prof.role === "customer";
    const ctx: Ctx = { url, anon, auth, admin, me, userId: who.user.id, customer };
    if (action === "send") return json(await send(ctx, body));
    if (action === "confirm") return json(await confirm(ctx, body));
    throw new Fail("Ação não disponível.", 400);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (issueInMessage(message)) { console.error("kaio", message); return json({ error: UNAVAILABLE, code: "provider_down" }, 503); }
    if (e instanceof Fail) return json({ error: customer && e.status >= 500 ? publicError(message) : message, code: e.code }, e.status);
    console.error("kaio", message);
    return json({ error: customer ? publicError(message) : message }, 500);
  }
});

async function entitlements(ctx: Ctx) {
  const { data, error } = await ctx.admin.rpc("kreator_entitlements", { p_user: ctx.userId });
  if (error) throw new Fail("Não consegui conferir o seu plano.", 500);
  return data as { tier: string; perms: string[]; balance: number; plan_id?: string };
}

/** o agente é só de quem tem plano (a equipe entra sempre): teste grátis e plano vencido ficam de fora */
function needsPlan(tier: string) {
  if (tier === "expired") throw new Fail("Seu plano venceu. Renove para voltar a usar o Agente IA.", 402, "plan_expired");
  if (tier !== "plan" && tier !== "staff") throw new Fail("O Agente IA faz parte dos planos. Adquira um para liberar.", 402, "plan_locked");
}

// ───────────────────────────── receber a mensagem ─────────────────────────────
async function send(ctx: Ctx, body: Row) {
  const chatId = String(body.chat_id ?? "");
  if (!UUID.test(chatId)) throw new Fail("Conversa inválida.");
  const { data: chat } = await ctx.me.from("kaio_chats").select("*").eq("id", chatId).maybeSingle();
  if (!chat) throw new Fail("Conversa não encontrada.", 404);
  const text = clip(body.text, 16_000);
  const ids = (Array.isArray(body.file_ids) ? body.file_ids : []).map(String).filter((x) => UUID.test(x)).slice(0, 20);
  const { data: files } = ids.length ? await ctx.me.from("kaio_files").select("*").eq("chat_id", chatId).in("id", ids) : { data: [] };
  if (!text && !files?.length) throw new Fail("Escreva ou anexe algo.");
  const ent = await entitlements(ctx);
  needsPlan(ent.tier);
  const since = new Date(Date.now() - 4 * 60_000).toISOString();
  const { data: busy } = await ctx.admin.from("kaio_messages").select("id, chat_id").eq("user_id", ctx.userId).eq("status", "running").gt("created_at", since);
  if (busy?.some((m) => m.chat_id === chatId)) throw new Fail("Ainda estou respondendo a anterior. Espere ou toque em parar.", 409);
  if ((busy?.length ?? 0) >= 3) throw new Fail("Você tem várias respostas em andamento. Espere uma terminar.", 429, "slow_down");

  // regenerar: não repete a mensagem da pessoa
  let userMessage: Row | null = null;
  if (body.retry) {
    const { data } = await ctx.me.from("kaio_messages").select("*").eq("chat_id", chatId).eq("role", "user").order("created_at", { ascending: false }).limit(1).maybeSingle();
    userMessage = data;
    if (!userMessage) throw new Fail("Nada para tentar de novo.");
  }

  const { data: state, error: se } = await ctx.admin.rpc("kaio_state", { p_user: ctx.userId });
  if (se || !state) throw new Fail("Não consegui conferir o seu limite de uso.", 500);

  if (!userMessage) {
    const { data, error } = await ctx.admin.from("kaio_messages").insert({
      chat_id: chatId, user_id: ctx.userId, role: "user", text, data: { files: (files ?? []).map((f) => ({ id: f.id, label: f.label, kind: f.kind, name: f.name })) },
    }).select("*").single();
    if (error || !data) throw new Fail("Não consegui guardar a mensagem.", 500);
    userMessage = data;
  }
  const first = chat.title === "Nova conversa";
  await ctx.admin.from("kaio_chats").update({ last_at: new Date().toISOString(), ...(first ? { title: clip(text.replace(/\s+/g, " "), 48) || clip(files?.[0]?.name, 48) || "Nova conversa" } : {}) }).eq("id", chatId);

  let paid = 0; const ref = `kaio:${userMessage!.id}:${Date.now()}`; let balance: number | null = null;
  if (state.over) {
    if (!state.extra) {
      const { data } = await ctx.admin.from("kaio_messages").insert({ chat_id: chatId, user_id: ctx.userId, role: "assistant", text: "Limite de uso atingido.", data: { bubbles: ["O seu limite de uso do agente acabou por agora."], limit: true } }).select("id").single();
      return { ok: true, user_message_id: userMessage!.id, assistant_id: data?.id, limited: true };
    }
    paid = Number(state.extra_price);
    const { data, error } = await ctx.admin.rpc("kreator_spend", { p_user: ctx.userId, p_amount: paid, p_action: "kaio_extra", p_ref: ref });
    if (error) {
      if (/insufficient_credits/.test(error.message)) throw new Fail("Seus créditos não são suficientes para continuar. Compre créditos ou espere o limite redefinir.", 402, "no_credits");
      throw new Fail(error.message, 500);
    }
    balance = Number(data);
  }
  const { data: answer, error } = await ctx.admin.from("kaio_messages").insert({
    chat_id: chatId, user_id: ctx.userId, role: "assistant", status: "running", data: { steps: [{ label: "Entendendo o seu pedido", state: "running" }] },
  }).select("id").single();
  if (error || !answer) { if (paid) await ctx.admin.rpc("kreator_refund", { p_user: ctx.userId, p_amount: paid, p_action: "kaio_extra", p_ref: ref }); throw new Fail("Não consegui começar a resposta.", 500); }
  const job = respond(ctx, { chat, message: userMessage!, answerId: answer.id, ent, first, paid, ref });
  background(job);
  if (typeof EdgeRuntime === "undefined") await job; // ensaio local
  return { ok: true, user_message_id: userMessage!.id, assistant_id: answer.id, ...(balance !== null ? { credits_left: balance } : {}) };
}

// ───────────────────────────── o que a pessoa vê da conta ─────────────────────────────
async function myBrands(ctx: Ctx) {
  let q = ctx.me.from("studio_brands").select("id, name, segment, handle, website, colors, fonts, voice, logo_asset_id, owner_id, is_base, kind, agency_id, type_profile").order("name").limit(200);
  // a equipe vê as pastas da casa e as próprias; as pastas de clientes ficam fora (nem o administrador entra nelas pelo agente)
  q = ctx.customer ? q.eq("owner_id", ctx.userId) : q.or(`owner_id.is.null,owner_id.eq.${ctx.userId}`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}
/** a primeira empresa de verdade; sem nenhuma, a primeira pasta que houver */
const firstCompany = (brands: Row[]) => brands.find((b) => !isAgency(b) && !b.is_base) ?? brands.find((b) => !b.is_base) ?? brands[0] ?? null;
const agencyOf = (brands: Row[], b: Row) => brands.find((a) => a.id === b.agency_id);
/** quem é de quem, para o agente não confundir agência com empresa */
function tree(brands: Row[]) {
  const line = (b: Row) => `${b.name} (${b.id})`;
  const agencies = brands.filter(isAgency).slice(0, 12), companies = brands.filter((b) => !isAgency(b));
  const out = agencies.map((a) => `- AGÊNCIA ${line(a)}: empresas ${companies.filter((c) => c.agency_id === a.id).slice(0, 30).map(line).join("; ") || "nenhuma ainda"}`);
  const loose = companies.filter((c) => !agencies.some((a) => a.id === c.agency_id)).slice(0, 40);
  if (loose.length) out.push(`- Empresas sem agência: ${loose.map(line).join("; ")}`);
  return out.join("\n");
}
/** arte avulsa: nenhuma identidade; valem só as regras gerais que a pessoa ensinou */
async function looseKit(ctx: Ctx): Promise<Kit> {
  const { data } = await ctx.me.from("kaio_memory").select("type, text, brand_id").is("brand_id", null).order("created_at").limit(60);
  return { ...emptyKit(""), loose: true, rules: ((data ?? []) as Row[]).map((m) => ({ type: m.type as "do" | "dont" | "info", text: clip(m.text, 240) })).slice(-30) };
}
const KIND_TABLE: Record<string, { table: string; versions?: string; fk?: string; label: string }> = {
  ads: { table: "ad_projects", versions: "ad_versions", fk: "project_id", label: "anúncio" },
  thumb: { table: "thumb_projects", versions: "thumb_versions", fk: "project_id", label: "thumbnail" },
  carousel: { table: "studio_generations", versions: "studio_images", fk: "generation_id", label: "carrossel" },
  static: { table: "studio_generations", versions: "studio_images", fk: "generation_id", label: "criativo" },
  logo: { table: "logo_projects", versions: "logo_versions", fk: "project_id", label: "logo" },
  layout: { table: "layout_projects", versions: "layout_sections", fk: "project_id", label: "layout de site" },
  studio: { table: "project_studios", versions: "project_studio_pieces", fk: "studio_id", label: "Studio" },
};
const nameOf = (kind: string, r: Row) => (kind === "carousel" || kind === "static" ? String(r.meta?.title || r.meta?.idea || r.input_text || KIND_TABLE[kind].label).split("\n")[0].slice(0, 80) : String(r.name ?? ""));

async function listCreations(ctx: Ctx, brands: Row[], o: { brand?: string; kind?: string; q?: string }) {
  const ids = o.brand ? brands.filter((b) => b.id === o.brand).map((b) => b.id) : brands.map((b) => b.id);
  if (!ids.length) return [];
  const out: Row[] = [];
  const kinds = o.kind && KIND_TABLE[o.kind] ? [o.kind] : Object.keys(KIND_TABLE);
  for (const kind of kinds) {
    const t = KIND_TABLE[kind];
    let q = ctx.me.from(t.table).select(kind === "carousel" || kind === "static" ? "id, brand_id, kind, input_text, meta, created_at" : "id, brand_id, name, created_at").in("brand_id", ids).order("created_at", { ascending: false }).limit(o.q ? 120 : 20);
    if (kind === "carousel" || kind === "static") q = q.eq("kind", kind);
    if (kind === "studio") q = q.not("source_kind", "in", "(kaio,padrao,agencia)");
    const { data, error } = await q;
    if (error) { console.warn("kaio listar", kind, error.message); continue; }
    for (const r of (data ?? []) as unknown as Row[]) out.push({ tipo: kind, id: r.id, nome: nameOf(kind, r), pasta: brands.find((b) => b.id === r.brand_id)?.name, pasta_id: r.brand_id, criado_em: String(r.created_at).slice(0, 10) });
  }
  const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const wanted = o.q ? fold(o.q) : "";
  return out.filter((x) => !wanted || fold(`${x.nome} ${x.pasta}`).includes(wanted)).sort((a, b) => b.criado_em.localeCompare(a.criado_em)).slice(0, 60);
}

async function readCreation(ctx: Ctx, brands: Row[], kind: string, id: string) {
  const t = KIND_TABLE[kind];
  if (!t || !UUID.test(id)) return null;
  const { data: p } = await ctx.me.from(t.table).select("*").eq("id", id).maybeSingle();
  if (!p || !brands.some((b) => b.id === p.brand_id)) return null;
  const { data: vs } = await ctx.me.from(t.versions!).select("*").eq(t.fk!, id).order("created_at", { ascending: false }).limit(40);
  const done = ((vs ?? []) as Row[]).filter((v) => v.status === "done" && v.storage_path);
  const facts: Row = { tipo: t.label, nome: nameOf(kind, p), pasta: brands.find((b) => b.id === p.brand_id)?.name, criado_em: String(p.created_at).slice(0, 10), imagens_prontas: done.length };
  if (p.form) facts.respostas = p.form;
  if (p.input_text) facts.pedido = clip(p.input_text, 2000);
  if (p.caption) facts.legenda = clip(p.caption, 800);
  if (kind === "carousel" || kind === "static") facts.textos = [...done].sort((a, b) => (a.slide_index ?? 0) - (b.slide_index ?? 0)).map((v) => clip(v.slide_text, 300)).filter(Boolean);
  if (kind === "studio") { facts.o_que_ele_sabe = p.memory; facts.regras = p.lessons; facts.pecas = done.slice(0, 12).map((v) => ({ formato: v.format, chamada: v.plan?.headline })); }
  const favorite = [...done].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
  return { facts: clip(JSON.stringify(facts), 7000), images: favorite.slice(0, 3).map((v) => String(v.storage_path)), brand: String(p.brand_id), name: String(facts.nome) };
}

/** tudo o que a pasta tem para uma arte: logo, cores, parceiras, artes aprovadas e as regras ensinadas */
async function loadKit(ctx: Ctx, brand: Row, link: Row | null): Promise<Kit> {
  const linked = link?.id && UUID.test(String(link.id)) ? String(link.id) : null;
  const [logo, ads, studios, mem] = await Promise.all([
    brand.logo_asset_id ? ctx.me.from("studio_assets").select("storage_path").eq("id", brand.logo_asset_id).eq("brand_id", brand.id).maybeSingle() : Promise.resolve({ data: null }),
    ctx.me.from("ad_projects").select("id, name, form, inputs, created_at").eq("brand_id", brand.id).order("created_at", { ascending: false }).limit(8),
    ctx.me.from("project_studios").select("id, name, source_id, refs, lessons, memory, updated_at").eq("brand_id", brand.id).neq("source_kind", "kaio").order("updated_at", { ascending: false }).limit(8),
    ctx.me.from("kaio_memory").select("type, text, brand_id").order("created_at").limit(120),
  ]);
  const projects = (ads.data ?? []) as Row[];
  if (linked && !projects.some((p) => p.id === linked)) { const { data } = await ctx.me.from("ad_projects").select("id, name, form, inputs, created_at").eq("id", linked).eq("brand_id", brand.id).maybeSingle(); if (data) projects.unshift(data); }
  const ids = projects.map((p) => p.id);
  const { data: arts } = ids.length ? await ctx.me.from("ad_versions").select("project_id, storage_path, favorite").in("project_id", ids).eq("status", "done").order("created_at", { ascending: false }).limit(60) : { data: [] };
  const kit = buildKit({ brand, brandLogo: (logo.data as Row | null)?.storage_path, ads: projects, adArts: ((arts ?? []) as Row[]).map((a) => ({ project_id: a.project_id, path: a.storage_path, favorite: !!a.favorite })), studios: (studios.data ?? []) as Row[], linkedId: linked });
  // a memória do próprio agente vem junto das regras dos Studios
  for (const m of ((mem.data ?? []) as Row[]).filter((x) => !x.brand_id || x.brand_id === brand.id)) if (!kit.rules.some((r) => r.text.toLowerCase() === String(m.text).toLowerCase())) kit.rules.push({ type: m.type, text: clip(m.text, 240) });
  kit.rules = kit.rules.slice(-50);
  return kit;
}

// ───────────────────────────── imagens e arquivos para a IA olhar ─────────────────────────────
type Part = Record<string, unknown>;
const textPart = (text: string): Part => ({ type: "input_text", text });
async function imagePart(admin: SupabaseClient, bucket: string, path: string, detail: "low" | "auto" = "low"): Promise<Part | null> {
  const { data } = await files(admin, bucket).download(path);
  if (!data || data.size > 12_000_000) return null;
  const mime = data.type?.startsWith("image/") ? data.type : /\.webp$/i.test(path) ? "image/webp" : /\.jpe?g$/i.test(path) ? "image/jpeg" : "image/png";
  return { type: "input_image", detail, image_url: `data:${mime};base64,${b64(new Uint8Array(await data.arrayBuffer()))}` };
}

async function transcribeFile(ctx: Ctx, f: Row, spent: { usd: number }) {
  if (typeof f.meta?.transcript === "string") return f.meta.transcript as string;
  const { data } = await files(ctx.admin, "kaio").download(f.path);
  if (!data || data.size > 25_000_000) return "";
  const r = await transcribeAudio({ key: await openaiKey(ctx.admin), bytes: new Uint8Array(await data.arrayBuffer()), mime: f.mime || data.type, models: ["gpt-4o-mini-transcribe", "whisper-1"] });
  const seconds = Number(f.meta?.duration) || data.size / 6000;
  spent.usd += (seconds / 60) * TRANSCRIBE_USD_MIN;
  f.meta = { ...f.meta, transcript: r.text.slice(0, 40_000) };
  await ctx.admin.from("kaio_files").update({ meta: f.meta }).eq("id", f.id);
  return r.text;
}

/** o conteúdo de um arquivo da conversa, do jeito que a IA consegue ler */
async function fileParts(ctx: Ctx, f: Row, spent: { usd: number }, detail: "low" | "auto" = "low"): Promise<Part[]> {
  const head = `@${f.label} (${f.kind}, "${f.name}")`;
  if (f.kind === "image") { const img = await imagePart(ctx.admin, "kaio", f.path, detail); return [textPart(head), ...(img ? [img] : [textPart("(não consegui abrir esta imagem)")])]; }
  if (f.kind === "pdf" || f.kind === "text") {
    const text = String(f.meta?.text ?? "");
    if (text.trim().length > 40 || f.kind === "text") return [textPart(`${head} — conteúdo:\n"""\n${text.slice(0, 40_000)}\n"""`)];
    // PDF sem texto (digitalizado): a IA lê o próprio arquivo
    const { data } = await files(ctx.admin, "kaio").download(f.path);
    if (!data || data.size > 8_000_000) return [textPart(`${head}: não consegui ler o texto deste PDF.`)];
    return [textPart(head), { type: "input_file", filename: `${f.label}.pdf`, file_data: `data:application/pdf;base64,${b64(new Uint8Array(await data.arrayBuffer()))}` }];
  }
  if (f.kind === "audio") return [textPart(`${head} — transcrição do áudio:\n"""\n${(await transcribeFile(ctx, f, spent)).slice(0, 30_000) || "(sem fala)"}\n"""`)];
  // vídeo: quadros em ordem + transcrição (preparados pela VPS)
  if (f.status !== "ready") return [textPart(`${head}: ${f.status === "error" ? f.error || "não consegui ler este vídeo" : "o vídeo ainda está sendo preparado; avise a pessoa e peça para mandar a pergunta de novo em um minuto"}.`)];
  const frames = (Array.isArray(f.meta?.frames) ? f.meta.frames : []) as string[], times = (f.meta?.times ?? []) as number[];
  const out: Part[] = [textPart(`${head} — VÍDEO de ${Math.round(Number(f.meta?.duration) || 0)} s. A seguir, ${frames.length} quadros em ordem.`)];
  for (let i = 0; i < frames.length; i++) { const img = await imagePart(ctx.admin, "kaio", frames[i]); if (img) out.push(textPart(`quadro aos ${Math.round(times[i] ?? 0)} s`), img); }
  out.push(textPart(`Transcrição do áudio do vídeo:\n"""\n${String(f.meta?.transcript ?? "").slice(0, 30_000) || "(sem fala)"}\n"""`));
  return out;
}

/** o vídeo é preparado pela VPS: espera um pouco antes de responder */
async function waitVideos(ctx: Ctx, files: Row[], stop: () => Promise<boolean>) {
  const until = Date.now() + 75_000;
  for (;;) {
    const waiting = files.filter((f) => f.kind === "video" && f.status === "processing");
    if (!waiting.length || Date.now() > until || await stop()) return;
    await new Promise((r) => setTimeout(r, 2500));
    const { data } = await ctx.admin.from("kaio_files").select("*").in("id", waiting.map((f) => f.id));
    for (const row of data ?? []) { const f = files.find((x) => x.id === row.id); if (f) Object.assign(f, row); }
  }
}

/** artes que o agente já gerou nesta conversa, pelo nome (arte-1, arte-2…) */
async function chatArts(ctx: Ctx, history: Row[]) {
  const listed = history.flatMap((m) => ((m.data?.proposal?.pieces ?? []) as Row[]).filter((p) => p.piece_id && p.label).map((p) => ({ label: String(p.label), id: String(p.piece_id), name: String(p.name), format: String(p.format) })));
  if (!listed.length) return [];
  const { data } = await ctx.me.from("project_studio_pieces").select("id, status, storage_path, brand_id, studio_id").in("id", listed.map((x) => x.id));
  return listed.map((x) => ({ ...x, ...(data ?? []).find((d) => d.id === x.id) as Row | undefined })) as Row[];
}

// ───────────────────────────── a resposta ─────────────────────────────
async function respond(ctx: Ctx, o: { chat: Row; message: Row; answerId: string; ent: { tier: string; perms: string[]; balance: number; plan_id?: string }; first: boolean; paid: number; ref: string }) {
  const spent = { usd: 0 };
  const steps: { label: string; state: string }[] = [{ label: "Entendendo o seu pedido", state: "running" }];
  const skills = new Set<string>();
  const alive = async () => (await ctx.admin.from("kaio_messages").select("status").eq("id", o.answerId).maybeSingle()).data?.status === "running";
  const show = async () => { await ctx.admin.from("kaio_messages").update({ data: { steps, skills: [...skills] } }).eq("id", o.answerId).eq("status", "running"); };
  const step = async (label: string) => {
    steps.forEach((s) => { s.state = "done"; });
    const had = steps.find((s) => s.label === label);
    if (had) had.state = "running"; else steps.push({ label, state: "running" });
    await show();
  };
  const stop = new AbortController(); let watching = true;
  (async () => { while (watching) { await new Promise((r) => setTimeout(r, 1500)); if (watching && !(await alive().catch(() => true))) { stop.abort(); watching = false; } } })();
  try {
    const [{ data: setting }, brands, { data: prior }, { data: memory }, { data: files }, { data: profile }, key] = await Promise.all([
      ctx.admin.from("kreator_settings").select("kaio_model").eq("id", 1).maybeSingle(),
      myBrands(ctx),
      ctx.me.from("kaio_messages").select("id, role, text, data, status, created_at").eq("chat_id", o.chat.id).lt("created_at", o.message.created_at).order("created_at", { ascending: false }).limit(30),
      ctx.me.from("kaio_memory").select("type, text, brand_id").order("created_at").limit(120),
      ctx.me.from("kaio_files").select("*").eq("chat_id", o.chat.id).order("created_at").limit(200),
      ctx.admin.from("profiles").select("full_name, role").eq("id", ctx.userId).maybeSingle(),
      openaiKey(ctx.admin),
    ]);
    const model = String(setting?.kaio_model || "gpt-6-luna");
    const history = ((prior ?? []) as Row[]).reverse().filter((m) => m.status !== "running");
    const brand = brands.find((b) => b.id === o.chat.brand_id) ?? firstCompany(brands);
    const { data: base } = await ctx.admin.from("studio_brands").select("*").eq("is_base", true).maybeSingle();
    const own = brand ? (await ctx.admin.from("studio_brands").select("*").eq("id", brand.id).maybeSingle()).data : null;
    const data: BrainData = { base, own };
    const allFiles = (files ?? []) as Row[];
    const current = ((o.message.data?.files ?? []) as Row[]).map((x) => allFiles.find((f) => f.id === x.id)).filter(Boolean) as Row[];
    const text = String(o.message.text ?? "");
    const arts = await chatArts(ctx, history);

    // quem sou, onde estou, o que lembro
    const mem = (memory ?? []).filter((m) => !m.brand_id || m.brand_id === brand?.id);
    const line = (t: string, label: string) => { const list = mem.filter((m) => m.type === t); return list.length ? `${label}\n- ${list.map((m) => m.text).join("\n- ")}` : ""; };
    const now = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full", timeStyle: "short" }).format(new Date());
    const context = [
      `# AGORA\n${now}`,
      `# QUEM ESTÁ FALANDO\n${profile?.full_name || "Cliente"}${ctx.customer ? "" : " (equipe da plataforma)"}. Plano: ${o.ent.tier}${o.ent.plan_id ? ` (${o.ent.plan_id})` : ""}.`,
      brand ? `${isAgency(brand) ? "# AGÊNCIA ESCOLHIDA (não é uma empresa: a identidade dela só vale em post da própria agência)" : `# EMPRESA ATUAL (ambiente desta conversa)${agencyOf(brands, brand) ? `; faz parte da agência ${agencyOf(brands, brand)!.name}, que NÃO aparece nas artes dela` : ""}`}\nid ${brand.id}\n${JSON.stringify({ nome: brand.name, ramo: brand.segment, rede: brand.handle, site: brand.website, cores: brand.colors, fontes: brand.fonts, voz: brand.voice, tem_logo: !!brand.logo_asset_id })}\n\n# AGÊNCIAS E EMPRESAS DA CONTA\n${tree(brands)}` : "# EMPRESA ATUAL\nA pessoa ainda não tem nenhuma empresa. Para gerar imagens é preciso criar uma (ofereça criar_pasta).",
      [line("do", "## Sempre (obrigatório)"), line("dont", "## Nunca"), line("info", "## Sobre a pessoa e o trabalho")].some(Boolean) ? `# MEMÓRIA\n${[line("do", "## Sempre (obrigatório)"), line("dont", "## Nunca"), line("info", "## Sobre a pessoa e o trabalho")].filter(Boolean).join("\n")}` : "",
      o.chat.summary ? `# RESUMO DESTA CONVERSA\n${o.chat.summary}` : "",
      allFiles.some((f) => !current.includes(f)) ? `# ARQUIVOS ANTERIORES DA CONVERSA (abra com ver_arquivo)\n${allFiles.filter((f) => !current.includes(f)).slice(-30).map((f) => `@${f.label} (${f.kind}) ${f.name}`).join("\n")}` : "",
      arts.length ? `# ARTES GERADAS NESTA CONVERSA (abra com ver_arquivo; para ajustar use "ajustar")\n${arts.slice(-30).map((a) => `@${a.label}: ${a.name} ${a.format} — ${a.status === "done" ? "pronta" : a.status ?? "apagada"}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n");

    const input: unknown[] = [];
    for (const m of history) {
      if (m.role === "user") { const att = ((m.data?.files ?? []) as Row[]).map((f) => `@${f.label}`).join(" "); input.push({ role: "user", content: `${clip(m.text, 4000)}${att ? `\n[anexos: ${att}]` : ""}` }); }
      else {
        const d = (m.data ?? {}) as Row;
        const extra = [
          d.proposal && `[proposta "${d.proposal.title}" (${d.proposal.status === "confirmed" ? "autorizada e gerada" : "aguardando autorização"}): ${(d.proposal.pieces as Row[]).map((p) => `${p.label ? `@${p.label} ` : ""}${p.name} ${p.format}`).join(", ")}]`,
          d.form && `[perguntei: ${(d.form.fields as Row[]).map((f) => f.label).join(" | ")}]`,
          ...((d.docs ?? []) as Row[]).map((x) => `[documento "${x.title}":\n${clip(x.content, 2500)}]`),
        ].filter(Boolean).join("\n");
        const said = ((d.bubbles ?? []) as string[]).join("\n") || m.text;
        if (said || extra) input.push({ role: "assistant", content: `${said}${extra ? `\n${extra}` : ""}` });
      }
    }

    // a mensagem de agora, com os anexos abertos
    const content: Part[] = [textPart(context)];
    const kit = brand ? await loadKit(ctx, brand, o.chat.link as Row | null) : null;
    if (kit) {
      const ofAgency = isAgency(brand);
      content.push(textPart(`${ofAgency ? "# KIT DA AGÊNCIA (use SOMENTE em post da própria agência; nunca em arte de empresa ou avulsa)" : "# KIT DA EMPRESA ATUAL (o gerador recebe tudo isto; respeite nas propostas)"}\n${kitSummary(kit)}`));
      if (kit.logo) { const img = await imagePart(ctx.admin, "studio", kit.logo); if (img) content.push(textPart(ofAgency ? "LOGO DA AGÊNCIA (só em post da própria agência)" : "LOGO OFICIAL DA MARCA"), img); }
    }
    // campanha vinculada: o agente entende o que foi feito antes
    const link = o.chat.link as Row | null;
    if (link?.id) {
      await step("Analisando a campanha vinculada");
      const c = await readCreation(ctx, brands, String(link.kind), String(link.id));
      if (c) {
        content.push(textPart(`# CAMPANHA VINCULADA (${link.kind}, id ${link.id})\n${c.facts}`));
        for (const p of c.images.slice(0, history.some((m) => m.role === "assistant") ? 1 : 3)) { const img = await imagePart(ctx.admin, "studio", p); if (img) content.push(img); }
      }
    }
    if (current.length) {
      if (current.some((f) => f.kind === "video")) await step("Assistindo ao vídeo");
      else if (current.some((f) => f.kind === "audio")) await step("Ouvindo o áudio");
      else await step(current.some((f) => f.kind === "pdf") ? "Lendo os arquivos" : "Olhando as imagens");
      await waitVideos(ctx, current, async () => !(await alive()));
      for (let i = 0; i < current.length; i++) content.push(...await fileParts(ctx, current[i], spent, i < 3 ? "auto" : "low"));
    }
    // artes citadas com @ também vão junto
    for (const a of arts.filter((x) => x.storage_path && new RegExp(`@${x.label}(?![\\w-])`, "i").test(text)).slice(0, 4)) { const img = await imagePart(ctx.admin, "studio", a.storage_path); if (img) content.push(textPart(`@${a.label}`), img); }
    for (const f of allFiles.filter((x) => !current.includes(x) && new RegExp(`@${x.label}(?![\\w-])`, "i").test(text)).slice(0, 6)) content.push(...await fileParts(ctx, f, spent));
    const codes = codesIn(text);
    if (codes.length) content.push(textPart(`# ATALHOS USADOS (direção para o gerador de imagem)\n${codes.map((c) => `/${c}: ${CODES[c] ?? ""}`).join("\n")}`));
    const preload = routeSkills(`${text} ${history.slice(-2).map((m) => m.text).join(" ")}`, current.some((f) => f.kind === "video"));
    if (brand && isAgency(brand) && !preload.includes("agencia")) preload.unshift("agencia");
    if (preload.length) { await step("Consultando o que eu sei sobre isso"); content.push(textPart(`# SKILLS JÁ ABERTAS PARA ESTE PEDIDO\n${openNodes(preload, data, skills)}`)); }
    content.push(textPart(`# MENSAGEM DE AGORA\n${text || "(só anexos)"}`));
    input.push({ role: "user", content });

    const tools = async (name: string, a: Row, extraImages: Part[]): Promise<unknown> => {
      if (name === "abrir_skill") return openNodes((Array.isArray(a.ids) ? a.ids : []).map(String), data, skills);
      if (name === "ver_pastas") {
        const ids = brands.map((b) => b.id);
        const counts: Record<string, Record<string, number>> = {};
        for (const [kind, t] of Object.entries(KIND_TABLE)) {
          if (kind === "static" || !ids.length) continue;
          const { data: rows } = await ctx.me.from(t.table).select("brand_id").in("brand_id", ids).limit(3000);
          for (const r of rows ?? []) { const c = (counts[r.brand_id] ??= {}); const k = kind === "carousel" ? "carrosseis_e_criativos" : kind; c[k] = (c[k] ?? 0) + 1; }
        }
        return brands.map((b) => ({ id: b.id, tipo: isAgency(b) ? "agencia" : "empresa", nome: b.name, agencia: agencyOf(brands, b)?.name, agencia_id: b.agency_id ?? undefined, ramo: b.segment, atual: b.id === brand?.id, criacoes: counts[b.id] ?? {} }));
      }
      if (name === "ver_criacoes") return await listCreations(ctx, brands, { brand: String(a.pasta_id ?? "") || undefined, kind: String(a.tipo ?? "") || undefined, q: clip(a.busca, 80) });
      if (name === "ver_criacao") {
        const c = await readCreation(ctx, brands, String(a.tipo), String(a.id));
        if (!c) return "Criação não encontrada.";
        for (const p of c.images) { const img = await imagePart(ctx.admin, "studio", p); if (img) extraImages.push(textPart(`imagem da criação "${c.name}"`), img); }
        return c.facts;
      }
      if (name === "ver_arquivo") {
        const label = clip(a.nome, 40).replace(/^@/, "").toLowerCase();
        const f = allFiles.find((x) => x.label.toLowerCase() === label);
        if (f) { extraImages.push(...await fileParts(ctx, f, spent, "auto")); return "Conteúdo anexado a seguir."; }
        const art = arts.find((x) => x.label.toLowerCase() === label && x.storage_path);
        if (art) { const img = await imagePart(ctx.admin, "studio", art.storage_path, "auto"); if (img) extraImages.push(textPart(`@${label}`), img); return "Imagem anexada a seguir."; }
        return "Não encontrei esse arquivo na conversa.";
      }
      if (name === "ver_pessoas_e_fontes") {
        const id = String(a.pasta_id ?? "") || brand?.id;
        const b = brands.find((x) => x.id === id);
        if (!b) return "Pasta não encontrada.";
        const { data: assets } = await ctx.me.from("studio_assets").select("id, kind, name, label").eq("brand_id", b.id).in("kind", ["character", "object", "logo"]).order("created_at", { ascending: false }).limit(60);
        return { personagens_e_objetos: (assets ?? []).map((x) => ({ id: x.id, tipo: x.kind, nome: x.label || x.name })), fontes: b.fonts, cores: b.colors, logo_definida: !!b.logo_asset_id };
      }
      if (name === "ver_conta") {
        const [{ data: price }, { data: st }, { data: plan }] = await Promise.all([ctx.admin.rpc("kreator_pricing"), ctx.admin.rpc("kaio_state", { p_user: ctx.userId }), o.ent.plan_id ? ctx.admin.from("kreator_plans").select("name, credits").eq("id", o.ent.plan_id).maybeSingle() : Promise.resolve({ data: null })]);
        const pct = (u: number, l: number | null) => (l ? `${Math.min(100, Math.round((u / l) * 100))}%` : "sem limite");
        return { creditos: ctx.customer ? o.ent.balance : "equipe não gasta créditos", plano: plan?.name ?? o.ent.tier, creditos_por_imagem: price ? { rascunho: price.draft, rapida: price.low, padrao: price.medium, hd: price.high, "4k": price["4k"] } : null, limite_5h_usado: pct(Number(st?.used5), st?.five), limite_semanal_usado: pct(Number(st?.used_week), st?.week), redefine_5h: st?.reset5_at, redefine_semana: st?.resetw_at };
      }
      if (name === "buscar_conversas") { const { data: found, error } = await ctx.me.rpc("kaio_search", { p_q: clip(a.texto, 200) }); return error ? "Não consegui buscar." : (found ?? []).slice(0, 8).map((x: Row) => ({ id: x.chat_id, titulo: x.title, trecho: x.snippet })); }
      if (name === "criar_pasta") {
        const n = clip(a.nome, 80);
        if (n.length < 2) return "Nome muito curto.";
        const kind = a.tipo === "agencia" ? "agency" : "company";
        const agency = kind === "company" ? brands.find((b) => b.id === String(a.agencia_id ?? "") && isAgency(b)) : undefined;
        const { data: made, error } = await ctx.me.from("studio_brands").insert({ name: n, kind, agency_id: agency?.id ?? null, segment: clip(a.ramo, 80) || null, created_by: ctx.userId, ...(ctx.customer ? { owner_id: ctx.userId } : {}) }).select("id, name, kind, agency_id").single();
        if (error) return /limit|limite/i.test(error.message) ? error.message : `Não consegui criar: ${error.message.slice(0, 120)}`;
        brands.push({ ...made, owner_id: ctx.customer ? ctx.userId : null });
        return { criada: made };
      }
      if (name === "renomear") {
        const kind = String(a.tipo), id = String(a.id), n = clip(a.nome, 80);
        if (!UUID.test(id) || n.length < 1) return "Pedido inválido.";
        if (kind === "conversa") { const { data: r } = await ctx.me.from("kaio_chats").update({ title: n }).eq("id", id).select("id"); return r?.length ? "Renomeada." : "Não consegui."; }
        if (kind === "pasta") {
          if (!brands.some((b) => b.id === id && !b.is_base)) return "Essa pasta não pode ser renomeada.";
          const { data: r, error } = await ctx.me.from("studio_brands").update({ name: n }).eq("id", id).select("id");
          return r?.length ? "Pasta renomeada." : `Não consegui renomear. ${error?.message ?? ""}`;
        }
        const t = KIND_TABLE[kind];
        if (!t) return "Tipo desconhecido.";
        const { data: row } = await ctx.me.from(t.table).select("*").eq("id", id).maybeSingle();
        if (!row || !brands.some((b) => b.id === row.brand_id)) return "Criação não encontrada.";
        const patch = t.table === "studio_generations" ? { meta: { ...(row.meta ?? {}), title: n } } : { name: kind === "studio" ? n.slice(0, 60) : n };
        const { data: r, error } = await ctx.me.from(t.table).update(patch).eq("id", id).select("id");
        return r?.length ? `Renomeado de "${nameOf(kind, row)}" para "${n}".` : `Não consegui renomear pelo agente. ${error?.message?.slice(0, 120) ?? ""}`;
      }
      if (name === "mover") {
        const to = String(a.destino_id);
        if (!brands.some((b) => b.id === to)) return "Pasta de destino não encontrada.";
        const results: string[] = [];
        for (const it of (Array.isArray(a.itens) ? a.itens : []).slice(0, 20) as Row[]) {
          const c = await readCreation(ctx, brands, String(it.tipo), String(it.id));
          if (!c) { results.push(`${it.id}: não encontrada`); continue; }
          const res = await fetch(`${ctx.url}/functions/v1/kreator-move`, { method: "POST", headers: { Authorization: ctx.auth, apikey: ctx.anon, "Content-Type": "application/json" }, body: JSON.stringify({ kind: it.tipo, id: it.id, to }) });
          const j = await res.json().catch(() => ({}));
          results.push(`"${c.name}": ${res.ok ? "movida" : j.error ?? "não consegui mover"} (estava em ${brands.find((b) => b.id === c.brand)?.name})`);
        }
        return { destino: brands.find((b) => b.id === to)?.name, resultado: results };
      }
      return "Ferramenta desconhecida.";
    };

    const instructions = systemPrompt();
    const dropAttachments = () => {
      let dropped = 0;
      for (const item of input as Row[]) {
        if (!Array.isArray(item.content)) continue;
        item.content = item.content.map((c: Row) => (c.type === "input_file" || c.type === "input_image" ? (dropped++, textPart("(este anexo não pôde ser aberto: está em um formato inválido ou danificado; diga isso à pessoa e peça para enviar de novo)")) : c));
      }
      return dropped > 0;
    };
    const call = async (force: boolean): Promise<Row> => {
      const timer = setTimeout(() => stop.abort(), 100_000);
      try {
        const res = await fetch("https://api.openai.com/v1/responses", {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: stop.signal,
          body: JSON.stringify({ model, instructions, input, tools: TOOLS, tool_choice: force ? { type: "function", name: "responder" } : "required", reasoning: { effort: "low" }, max_output_tokens: 9000, store: false, include: ["reasoning.encrypted_content"], prompt_cache_key: `kaio-${ctx.userId}`.slice(0, 64) }),
        });
        if (!res.ok) {
          const detail = (await res.text()).slice(0, 500);
          // um anexo estragado não pode derrubar a resposta: tira os arquivos e tenta de novo, avisando a pessoa
          if (res.status === 400 && /invalid_(file|image)|badly formatted|corrupted|image_parse/i.test(detail) && dropAttachments()) return await call(force);
          throw new Error(`OpenAI (agente): ${res.status} ${detail}`);
        }
        const j = await res.json();
        spent.usd += usageCost(model, j.usage);
        return j as Row;
      } finally { clearTimeout(timer); }
    };

    const started = Date.now();
    let answer: Answer | null = null;
    const known = null;
    for (let round = 0; round < 8 && !answer; round++) {
      if (!(await alive())) throw new Fail("Resposta interrompida.", 409, "canceled");
      const out = await call(round >= 6 || Date.now() - started > 70_000);
      const items = (out.output ?? []) as Row[];
      input.push(...items);
      const calls = items.filter((i) => i.type === "function_call");
      if (!calls.length) {
        const said = items.filter((i) => i.type === "message").flatMap((i) => (i.content ?? []) as Row[]).map((c) => c.text ?? "").join("\n").trim();
        if (!said) continue;
        answer = sanitizeAnswer({ mensagens: said.split(/\n{2,}/).slice(0, 5) }, { allow4k: false, known });
        break;
      }
      const extraImages: Part[] = [];
      const alone = calls.length === 1;
      for (const c of calls) {
        let args: Row = {};
        try { args = JSON.parse(c.arguments || "{}"); } catch { input.push({ type: "function_call_output", call_id: c.call_id, output: "Argumentos inválidos. Chame de novo em JSON." }); continue; }
        if (c.name === "responder") {
          if (alone) answer = sanitizeAnswer(args, { allow4k: o.ent.tier === "staff" || o.ent.perms.includes("4k"), known });
          else input.push({ type: "function_call_output", call_id: c.call_id, output: "Leia os resultados das outras ferramentas e chame responder de novo." });
          continue;
        }
        await step(STEP_LABEL[c.name] ?? "Trabalhando");
        let result: unknown;
        try { result = await tools(c.name, args, extraImages); } catch (e) { console.warn("kaio ferramenta", c.name, e instanceof Error ? e.message : String(e)); result = "A ferramenta falhou."; }
        input.push({ type: "function_call_output", call_id: c.call_id, output: clip(typeof result === "string" ? result : JSON.stringify(result), 26_000) });
      }
      if (extraImages.length) input.push({ role: "user", content: extraImages });
    }
    if (!answer) throw new Error("O agente não concluiu a resposta.");
    await step("Escrevendo a resposta");

    // o cliente nunca leva embora o treino da casa
    if (ctx.customer) {
      const found = copied({ b: answer.bubbles, d: answer.docs }, [base?.skill_doc, base?.logo_skill_doc, base?.thumb_skill_doc, base?.layout_skill_doc, base?.ad_skill_doc, base?.branding_skill_doc, instructions]);
      if (found >= 30) { console.warn("kaio: resposta retida (cópia do treino)", found, ctx.userId); answer = sanitizeAnswer({ mensagens: ["Isso eu não posso mostrar. Mas me diga o que você quer criar que eu cuido do resto."] }, { allow4k: false, known }); }
    }

    // proposta de imagens com o preço calculado pelo servidor
    let proposal: Row | null = null;
    if (answer.proposal) {
      const target = brands.find((b) => b.id === answer!.proposal!.brand_id) ?? brand;
      const { data: price } = await ctx.admin.rpc("kreator_pricing");
      const pieces = answer.proposal.pieces.map((p) => ({ ...p, cost: ctx.customer ? Number(price?.[p.quality] ?? 0) : 0 }));
      // agência escolhida: ou é post dela, ou é arte avulsa (sem identidade nenhuma)
      const mode = target && isAgency(target) ? (answer.proposal.agency_post ? "own" : "loose") : null;
      const pack = target ? (mode === "loose" ? await looseKit(ctx) : target.id === brand?.id && kit ? kit : await loadKit(ctx, target, o.chat.link as Row | null)) : null;
      const sends = pack ? { logo: pack.logo, logo_from: pack.logoFrom, rules: pack.rules.filter((r) => r.type !== "info").map((r) => r.text).slice(0, 8), partners: pack.partners.length, arts: pack.arts.length } : null;
      proposal = { ...answer.proposal, brand_id: target?.id ?? "", brand_name: target?.name ?? "", agency_mode: mode, pieces, total: pieces.reduce((n, p) => n + p.cost, 0), free: !ctx.customer, status: "open", sends };
    }
    // memória nova (sem repetir)
    let remembered: Row[] = [];
    if (answer.remember.length) {
      const have = new Set((memory ?? []).map((m) => String(m.text).toLowerCase()));
      const fresh = answer.remember.filter((m) => !have.has(m.text.toLowerCase()));
      if (fresh.length) { const { data: saved, error } = await ctx.admin.from("kaio_memory").insert(fresh.map((m) => ({ ...m, user_id: ctx.userId, chat_id: o.chat.id }))).select("id, type, text"); if (error) console.warn("kaio memória", error.message); remembered = saved ?? []; }
    }
    steps.forEach((s) => { s.state = "done"; });
    const final = {
      bubbles: answer.bubbles, steps: steps.length > 2 ? steps : [], skills: [...skills].map((id) => NODES[id]?.title).filter(Boolean),
      ...(answer.form ? { form: answer.form } : {}), ...(proposal ? { proposal } : {}), ...(answer.docs.length ? { docs: answer.docs } : {}), ...(answer.approval ? { approval: answer.approval } : {}),
      ...(answer.buttons.length ? { buttons: answer.buttons } : {}), ...(answer.suggestions.length ? { suggestions: answer.suggestions } : {}), ...(remembered.length ? { remembered } : {}), ...(o.paid ? { paid: o.paid } : {}),
    };
    const said = [...answer.bubbles, ...answer.docs.map((d) => `${d.title}\n${d.content}`)].join("\n");
    const { data: kept } = await ctx.admin.from("kaio_messages").update({ status: "done", text: said.slice(0, 40_000), data: final, cost_usd: spent.usd.toFixed(5) }).eq("id", o.answerId).eq("status", "running").select("id");
    if (kept?.length) {
      const early = history.filter((m) => m.role === "user").length < 2;
      const patch: Row = { last_at: new Date().toISOString() };
      if (answer.title && (o.first || early)) patch.title = answer.title;
      if (answer.summary) patch.summary = answer.summary;
      if (brand && !o.chat.brand_id) patch.brand_id = brand.id;
      await ctx.admin.from("kaio_chats").update(patch).eq("id", o.chat.id);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const canceled = stop.signal.aborted || (e instanceof Fail && e.code === "canceled");
    if (!canceled) console.error("kaio resposta", message);
    // parou ou falhou: o crédito da mensagem extra volta
    if (o.paid) await ctx.admin.rpc("kreator_refund", { p_user: ctx.userId, p_amount: o.paid, p_action: "kaio_extra", p_ref: o.ref });
    const stopped = canceled && !(await alive().catch(() => false));
    if (!stopped) await ctx.admin.from("kaio_messages").update({ status: "error", error: ctx.customer ? (issueInMessage(message) ? UNAVAILABLE : publicError(message)) : message.slice(0, 600), data: { steps: [] }, cost_usd: spent.usd.toFixed(5) }).eq("id", o.answerId).eq("status", "running");
    else await ctx.admin.from("kaio_messages").update({ data: { steps: [] }, cost_usd: spent.usd.toFixed(5) }).eq("id", o.answerId);
  } finally {
    watching = false;
    // o limite conta o que a IA realmente consumiu (mensagem paga com créditos não pesa nele)
    if (!o.paid && ctx.customer && spent.usd > 0) { const { error } = await ctx.admin.rpc("kaio_charge", { p_user: ctx.userId, p_cost: Number(spent.usd.toFixed(6)) }); if (error) console.error("kaio uso", error.message); }
  }
}

// ───────────────────────────── a pessoa autorizou as imagens ─────────────────────────────
async function confirm(ctx: Ctx, body: Row) {
  const id = String(body.message_id ?? "");
  if (!UUID.test(id)) throw new Fail("Proposta inválida.");
  const { data: message } = await ctx.me.from("kaio_messages").select("*").eq("id", id).maybeSingle();
  const proposal = message?.data?.proposal as Row | undefined;
  if (!message || !proposal) throw new Fail("Proposta não encontrada.", 404);
  if (proposal.status !== "open") throw new Fail("Essa proposta já foi autorizada.", 409);
  const { data: chat } = await ctx.me.from("kaio_chats").select("*").eq("id", message.chat_id).single();
  const brands = await myBrands(ctx);
  const brand = brands.find((b) => b.id === (String(body.brand_id ?? "") || proposal.brand_id)) ?? brands.find((b) => b.id === chat?.brand_id) ?? firstCompany(brands);
  if (!chat || !brand) throw new Fail("Escolha uma empresa para guardar as imagens.", 400, "no_brand");
  // só sai com a identidade da agência o que foi proposto como post dela
  const loose = isAgency(brand) && !(proposal.agency_mode === "own" && proposal.brand_id === brand.id);
  const key = loose ? `${brand.id}:avulsa` : String(brand.id);
  const wanted = Array.isArray(body.indexes) ? new Set(body.indexes.map(Number)) : null;
  const all = proposal.pieces as (ProposalPiece & { cost: number })[];
  const quality = ["draft", "low", "medium", "high", "4k"].includes(String(body.quality)) ? String(body.quality) : "";
  const ent = await entitlements(ctx);
  needsPlan(ent.tier);
  const chosen = all.map((p, i) => ({ ...p, i, quality: quality || p.quality })).filter((p) => !wanted || wanted.has(p.i));
  if (!chosen.length) throw new Fail("Escolha pelo menos uma imagem.");
  if (chosen.some((p) => p.quality === "4k") && ctx.customer && !ent.perms.includes("4k")) throw new Fail("A qualidade 4K Ultra é liberada a partir do plano Designer Pro.", 403, "plan_locked");
  const { data: price } = await ctx.admin.rpc("kreator_pricing");
  const total = ctx.customer ? chosen.reduce((n, p) => n + Number(price?.[p.quality] ?? 0), 0) : 0;
  if (ctx.customer && ent.balance < total) throw new Fail(`Essas imagens usam ${total} créditos e você tem ${ent.balance}.`, 402, "no_credits");

  // trava: dois toques não geram duas vezes
  const { data: locked } = await ctx.admin.from("kaio_messages").update({ data: { ...message.data, proposal: { ...proposal, status: "confirmed" } } }).eq("id", id).eq("data->proposal->>status", "open").select("id");
  if (!locked?.length) throw new Fail("Essa proposta já foi autorizada.", 409);
  let made = "";
  try {
    const studios = (chat.studios ?? {}) as Record<string, string>;
    let studioId = studios[key];
    if (studioId) { const { data: has } = await ctx.admin.from("project_studios").select("id").eq("id", studioId).eq("brand_id", brand.id).maybeSingle(); if (!has) studioId = ""; }
    const kit = loose ? await looseKit(ctx) : await loadKit(ctx, brand, chat.link as Row | null);
    const title = loose ? "Avulsas" : clip(brand.name, 60) || "Marca";
    const about = { what: loose ? "" : brand.name, colors: kit.colors, tone: loose ? "" : brand.voice ?? "", notes: clip(chat.summary, 1500) };
    const lessons = kit.rules.map((r, i) => ({ id: `k${i}`, type: r.type, text: r.text }));
    const taught = fontsInRules(kit.rules.filter((r) => r.type === "do").map((r) => r.text));
    if (!studioId) {
      const { data: s, error } = await ctx.admin.from("project_studios").insert({ brand_id: brand.id, created_by: ctx.userId, name: title, source_kind: "kaio", memory: about, lessons, refs: [], learned: true, kind: "static", format: "4:5" }).select("id").single();
      if (error || !s) throw new Fail(`Não consegui preparar o estúdio das imagens. ${error?.message ?? ""}`, 500);
      studioId = s.id;
      await ctx.admin.from("kaio_chats").update({ studios: { ...studios, [key]: studioId }, brand_id: chat.brand_id ?? brand.id }).eq("id", chat.id);
    } else await ctx.admin.from("project_studios").update({ memory: about, lessons, name: title }).eq("id", studioId);

    // as imagens citadas são copiadas para a pasta do estúdio (o gerador só lê arquivos da própria empresa)
    const { data: files } = await ctx.me.from("kaio_files").select("*").eq("chat_id", chat.id);
    const { data: msgs } = await ctx.me.from("kaio_messages").select("data").eq("chat_id", chat.id).eq("role", "assistant");
    const arts = await chatArts(ctx, (msgs ?? []) as Row[]);
    const copies = new Map<string, string>();
    const bring = async (bucket: string, path: string) => {
      const k = `${bucket}:${path}`;
      if (copies.has(k)) return copies.get(k)!;
      const { data: blob } = await files(ctx.admin, bucket).download(path);
      if (!blob) return "";
      const ext = (/\.(png|jpe?g|webp)$/i.exec(path)?.[1] ?? "png").toLowerCase();
      const to = `${brand.id}/studios/${studioId}/in/${crypto.randomUUID().slice(0, 12)}.${ext}`;
      const { error } = await files(ctx.admin, "studio").upload(to, blob, { contentType: blob.type || `image/${ext === "jpg" ? "jpeg" : ext}` });
      if (error) { console.error("kaio cópia", error.message); return ""; }
      copies.set(k, to);
      return to;
    };
    const asset = async (assetId: string) => (await ctx.me.from("studio_assets").select("storage_path, label, name, meta").eq("id", assetId).eq("brand_id", brand.id).maybeSingle()).data as Row | null;
    // tudo que veio na última mensagem com anexos vale para as peças que não dizem quais imagens usar
    const { data: lastWith } = await ctx.me.from("kaio_messages").select("data").eq("chat_id", chat.id).eq("role", "user").lte("created_at", message.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const recent = (((lastWith?.data as Row | undefined)?.files ?? []) as Row[]).filter((f) => f.kind === "image").map((f) => String(f.label).toLowerCase());
    let next = arts.reduce((n, a) => Math.max(n, Number(/^arte-(\d+)$/.exec(a.label)?.[1] ?? 0)), 0) + 1;

    const rows: Row[] = [];
    const tasks: Row[] = [];
    const taskOf = new Map<string, number>();
    for (const p of chosen) {
      const refs: Row[] = [];
      const names = p.refs.length ? p.refs : p.adjust ? [] : recent;
      for (const n of names) {
        const f = (files ?? []).find((x) => x.label.toLowerCase() === n && x.kind === "image");
        const art = arts.find((x) => x.label === n && x.storage_path);
        const path = f ? await bring("kaio", f.path) : art ? await bring("studio", art.storage_path) : "";
        if (path) refs.push({ path, label: n, role: /logo/i.test(n) ? "logo" : "new" });
      }
      // a logo: a que a pessoa anexou e a proposta apontou; senão a da pasta (identidade, campanha ou Studio)
      const sent = p.logoRef ? (files ?? []).find((x) => x.label.toLowerCase() === p.logoRef && x.kind === "image") : null;
      if (sent) { const path = await bring("kaio", sent.path); if (path) { const had = refs.findIndex((r) => r.label === sent.label); if (had >= 0) refs.splice(had, 1); refs.unshift({ path, label: sent.label, role: "logo" }); } }
      const useLogo = p.kind === "photo" || p.kind === "thumb" ? p.logo : true;
      if (useLogo && kit.logo && !refs.some((r) => r.role === "logo")) refs.unshift({ path: kit.logo, role: "logo" });
      for (const c of p.cast) { const who = await asset(c); const path = who ? await bring("studio", String(who.meta?.face_path || who.storage_path)) : ""; if (path) refs.push({ path, role: "person", label: clip(who!.label || who!.name, 60) }); }
      let parent: string | null = null;
      if (p.adjust) {
        const art = arts.find((x) => x.label === p.adjust && x.storage_path);
        if (art && art.brand_id === brand.id) parent = art.piece_id ?? art.id;
        else if (art) { const path = await bring("studio", art.storage_path); if (path) refs.unshift({ path, label: p.adjust, role: "new" }); }
      }
      const key = p.kind === "carousel" ? `c:${p.format}:${p.quality}` : `p:${p.i}`;
      let task = taskOf.get(key);
      if (task === undefined) {
        task = tasks.length; taskOf.set(key, task);
        tasks.push({ title: p.name, brief: clip([proposal.brief || proposal.title, p.kind === "carousel" ? "" : p.plan.notes].filter(Boolean).join(" — "), 700), kind: p.kind, format: p.format, quality: p.quality, count: 0, refs: [] });
      }
      tasks[task].count += 1;
      // as letras ensinadas entram na amostra desenhada e valem sobre a escolha do momento
      const fonts = p.kind === "photo" ? p.plan.fonts : [...taught, ...(p.plan.fonts ?? []).filter((f) => !taught.some((t) => t.family === f.family && t.weight === f.weight))].slice(0, 3);
      rows.push({ studio_id: studioId, brand_id: brand.id, parent_id: parent, kind: p.kind, format: p.format, position: tasks[task].count, quality: p.quality, plan: { ...p.plan, fonts, use_logo: useLogo }, task, ref_paths: refs.length ? refs : null, _i: p.i });
    }
    const { data: turn, error } = await ctx.admin.from("project_studio_turns").insert({
      studio_id: studioId, brand_id: brand.id, created_by: ctx.userId, request: clip(proposal.brief || proposal.title, 2000) || proposal.title, reply: "", kind: rows[0].kind, format: rows[0].format, count: rows.length, quality: rows[0].quality, inputs: [], agent: { tasks, kit },
    }).select("id").single();
    if (error || !turn) throw new Fail("Não consegui preparar as imagens.", 500);
    made = turn.id;
    const { data: pieces, error: pe } = await ctx.admin.from("project_studio_pieces").insert(rows.map(({ _i, ...r }) => ({ ...r, turn_id: turn.id }))).select("id, position, task, kind, turn_id");
    if (pe || !pieces) throw new Fail(`Não consegui preparar as imagens. ${pe?.message ?? ""}`, 500);
    const labeled = all.map((p, i) => {
      const k = rows.findIndex((r) => r._i === i);
      if (k < 0) return p;
      const piece = pieces.find((x) => x.task === rows[k].task && x.position === rows[k].position);
      return { ...p, quality: rows[k].quality, cost: ctx.customer ? Number(price?.[rows[k].quality] ?? 0) : 0, piece_id: piece?.id, label: `arte-${next++}` };
    });
    await ctx.admin.from("kaio_messages").update({ data: { ...message.data, proposal: { ...proposal, brand_id: brand.id, brand_name: brand.name, agency_mode: isAgency(brand) ? (loose ? "loose" : "own") : null, pieces: labeled, total, status: "confirmed", studio_id: studioId, turn_id: turn.id } } }).eq("id", id);
    await ctx.admin.from("kaio_chats").update({ last_at: new Date().toISOString() }).eq("id", chat.id);
    return { ok: true, studio_id: studioId, total, pieces };
  } catch (e) {
    if (made) await ctx.admin.from("project_studio_turns").delete().eq("id", made);
    await ctx.admin.from("kaio_messages").update({ data: message.data }).eq("id", id);
    throw e;
  }
}

// ───────────────────────────── vídeo (VPS) ─────────────────────────────
const MAX_FRAMES = 16;
async function videoRow(admin: SupabaseClient, body: Row) {
  const id = String(body.id ?? "");
  if (!UUID.test(id)) throw new Fail("Pedido inválido.");
  const { data } = await admin.from("kaio_files").select("*").eq("id", id).eq("kind", "video").eq("status", "processing").maybeSingle();
  if (!data) throw new Fail("Trabalho não encontrado.", 404);
  return data as Row;
}
const videoDir = (f: Row) => `${f.user_id}/${f.chat_id}/v/${f.id}`;
async function videoJob(admin: SupabaseClient, body: Row) {
  const f = await videoRow(admin, body);
  const bucket = files(admin, "kaio");
  const { data: src, error } = await bucket.createSignedUrl(f.path, 900);
  if (error || !src) { await admin.from("kaio_files").update({ status: "error", error: "O vídeo não chegou ao servidor. Envie de novo." }).eq("id", f.id); throw new Fail("Vídeo ausente.", 404); }
  const paths = [...Array.from({ length: MAX_FRAMES }, (_, i) => `${videoDir(f)}/f${String(i + 1).padStart(2, "0")}.jpg`), `${videoDir(f)}/audio.mp3`];
  await bucket.remove(paths);
  const slots = await Promise.all(paths.map(async (path) => { const { data, error } = await bucket.createSignedUploadUrl(path); if (error || !data) throw new Fail(`Não consegui abrir o envio: ${error?.message}`, 500); return { path, url: data.signedUrl }; }));
  return { ok: true, url: src.signedUrl, frames: slots.slice(0, MAX_FRAMES), audio: slots[MAX_FRAMES], max_seconds: 1200 };
}
async function videoDone(admin: SupabaseClient, body: Row) {
  const f = await videoRow(admin, body);
  const bucket = files(admin, "kaio");
  const n = Math.max(0, Math.min(MAX_FRAMES, Number(body.frames) || 0));
  const frames = Array.from({ length: n }, (_, i) => `${videoDir(f)}/f${String(i + 1).padStart(2, "0")}.jpg`);
  const duration = Math.max(0, Math.min(36_000, Number(body.duration) || 0));
  let transcript = "";
  if (body.audio === true) {
    const path = `${videoDir(f)}/audio.mp3`;
    const { data } = await bucket.download(path);
    if (data && data.size > 1500 && data.size <= 25_000_000) {
      try {
        transcript = (await transcribeAudio({ key: await openaiKey(admin), bytes: new Uint8Array(await data.arrayBuffer()), mime: "audio/mpeg", models: ["gpt-4o-mini-transcribe", "whisper-1"] })).text;
        const { data: who } = await admin.from("profiles").select("role").eq("id", f.user_id).maybeSingle();
        if (who?.role === "customer") await admin.rpc("kaio_charge", { p_user: f.user_id, p_cost: Number(((Math.min(duration, 1200) / 60) * TRANSCRIBE_USD_MIN).toFixed(6)) });
      } catch (e) { console.error("kaio transcrição", e instanceof Error ? e.message : String(e)); }
    }
    await bucket.remove([path]);
  }
  if (!n && !transcript) return await videoFail(admin, body);
  const times = (Array.isArray(body.times) ? body.times : []).slice(0, n).map(Number);
  // o vídeo original é apagado: ficam só os quadros e a transcrição
  await bucket.remove([f.path]);
  const { error } = await admin.from("kaio_files").update({ status: "ready", error: null, meta: { ...f.meta, frames, times, duration, transcript: transcript.slice(0, 40_000) } }).eq("id", f.id);
  if (error) throw new Fail(error.message, 500);
  return { ok: true };
}
async function videoFail(admin: SupabaseClient, body: Row) {
  const f = await videoRow(admin, body);
  console.warn("kaio vídeo falhou", f.id, clip(body.error, 300));
  if (Number(f.tries) >= 3 || body.final === true) {
    await files(admin, "kaio").remove([f.path]);
    await admin.from("kaio_files").update({ status: "error", error: "Não consegui ler este vídeo. Tente em MP4." }).eq("id", f.id);
  } else await admin.from("kaio_files").update({ claimed_at: null }).eq("id", f.id);
  return { ok: true };
}

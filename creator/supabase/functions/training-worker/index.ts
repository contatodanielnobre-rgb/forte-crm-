// A fila de treinos: cada chamada faz UM passo (um lote de imagens ou um manual), grava o andamento e chama a si mesma.
// O banco retoma a cada minuto o que parar. Nada depende de a página estar aberta. Uma imagem com problema é pulada,
// uma queda do serviço espera e tenta de novo, e tudo fica no diário (training_logs). As análises são as mesmas ações
// da studio-generate, chamadas em nome de quem pediu o treino.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
declare const EdgeRuntime: any;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_PARALLEL = 4;
/** esperas maiores que isto ficam por conta do banco, que acorda o treino na hora marcada */
const NAP_MS = 20_000;
const FATAL = ["no_credits", "plan_expired", "plan_locked", "admin_only", "slow_down", "provider_down", "blocked", "path_not_allowed"];

const KIND: Record<string, string> = { ad: "ad_ref", thumb: "thumb_ref", logo: "logo_ref", layout: "site_ref", branding: "brand_ref", carousel: "reference" };
const TOOLS = ["ad", "thumb", "logo", "layout", "branding", "carousel", "typography"];
type Phase = "observe" | "train" | "agent" | "styles" | "type" | "profile";
function phasesOf(job: Row, isBase: boolean, advanced: boolean): Phase[] {
  if (job.tool === "typography") return ["type", "profile"];
  const extra: Phase[] = advanced ? ["type", "profile"] : [];
  if (job.tool === "thumb") return ["observe", ...extra, "train"];
  if (job.tool === "carousel") return [...(advanced ? ["observe" as Phase] : []), "train", ...(isBase ? ["agent", "styles"] as Phase[] : []), ...extra];
  return ["observe", "train", ...extra];
}

async function secretOf(admin: SupabaseClient) {
  const { data } = await admin.from("settings").select("value").eq("key", "agent_secret").maybeSingle();
  return String((data?.value as { secret?: string } | null)?.secret ?? "");
}

async function log(admin: SupabaseClient, job: Row, level: "info" | "warn" | "error", phase: string, message: string, detail?: Row) {
  if (level !== "info") console.warn("[treino]", job.id, phase, message, detail ? JSON.stringify(detail) : "");
  const { error } = await admin.from("training_logs").insert({ job_id: job.id, level, phase, message: message.slice(0, 500), detail: detail ?? null });
  if (error) console.warn("[treino] diário", error.message);
}

/** chama uma ação da studio-generate em nome de quem pediu o treino */
async function studio(secret: string, owner: string, body: Row): Promise<Row> {
  const url = Deno.env.get("STUDIO_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/studio-generate`;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, apikey: key, "x-job-secret": secret, "x-job-owner": owner }, body: JSON.stringify(body), signal: AbortSignal.timeout(135_000) });
  const text = await res.text();
  let data: Row = {};
  try { data = JSON.parse(text) as Row; } catch { /* resposta que não é JSON: vai para o diário como texto */ }
  if (!res.ok || data.error) throw Object.assign(new Error(String(data.error ?? `a análise respondeu ${res.status}`)), { code: String(data.code ?? ""), status: res.status, detail: String(data.detail ?? (data.error ? "" : text.slice(0, 300))) });
  return data;
}

async function paged<T>(page: (a: number, b: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const all: T[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data as T[]));
    if ((data as T[]).length < 1000) break;
  }
  return all;
}

const kindOf = (job: Row): string => (job.tool === "typography" ? job.kind : KIND[job.tool]);

/** o que cada fase em lotes ainda precisa processar */
async function itemsOf(admin: SupabaseClient, job: Row, phase: Phase, reread: boolean): Promise<string[]> {
  const kind = kindOf(job);
  if (phase === "observe" && job.tool === "layout") {
    const rows = await paged<{ id: string; observation: unknown }>((a, b) => admin.from("layout_sites").select("id, observation").eq("brand_id", job.brand_id).order("created_at").order("id").range(a, b));
    return rows.filter((r) => reread || !r.observation).map((r) => r.id);
  }
  const rows = await paged<{ id: string; meta: Row | null; type_read: unknown }>((a, b) => {
    let q = admin.from("studio_assets").select("id, meta, type_read").eq("brand_id", job.brand_id).eq("kind", kind);
    if (phase === "type" && kind === "site_ref") q = q.eq("site_order", 0);
    return q.order("created_at").order("id").range(a, b);
  });
  if (phase === "type") return rows.filter((r) => (job.tool === "typography" && reread) || !r.type_read).map((r) => r.id);
  const done = (r: { meta: Row | null }) => (job.tool === "logo" || job.tool === "carousel" ? !!r.meta?.summary : !!r.meta);
  return rows.filter((r) => reread || !done(r)).map((r) => r.id);
}
const sizeOf = (job: Row, phase: Phase) => (phase === "type" ? 6 : job.tool === "layout" ? 1 : job.tool === "thumb" ? 8 : 6);

function callFor(job: Row, phase: Phase, batch: string[]): Row {
  const brand_id = job.brand_id, kind = kindOf(job);
  if (phase === "type") return { action: "type_read", brand_id, kind, asset_ids: batch };
  if (phase === "profile") return { action: "type_profile", brand_id, kind };
  if (phase === "agent") return { action: "train_agent" };
  if (phase === "styles") return { action: "train_styles" };
  if (phase === "observe") {
    if (job.tool === "layout") return { action: "layout_observe", site_id: batch[0] };
    const action = { ad: "ad_observe", thumb: "thumb_observe", logo: "logo_observe", branding: "brand_observe", carousel: "ref_observe" }[job.tool as "ad"];
    return { action, brand_id, kind, asset_ids: batch };
  }
  const action = { ad: "ad_train", thumb: "thumb_train", logo: "logo_train", layout: "layout_train", branding: "brand_train", carousel: "carousel_train" }[job.tool as "ad"];
  return { action, brand_id, analyze: true };
}

const LABEL: Record<Phase, string> = { observe: "A IA está analisando cada referência", train: "Escrevendo o manual", agent: "Treinando o criador de prompts", styles: "Aprendendo os estilos", type: "Lendo a tipografia", profile: "Organizando as fontes por categoria" };

/** nome e caminho das imagens de um lote, para o diário apontar exatamente qual deu problema */
async function describe(admin: SupabaseClient, job: Row, phase: Phase, ids: string[]) {
  if (phase === "observe" && job.tool === "layout") return (await admin.from("layout_sites").select("id, name").in("id", ids)).data ?? [];
  return (await admin.from("studio_assets").select("id, label, storage_path").in("id", ids)).data ?? [];
}

/** um passo do treino; devolve em quantos ms dar o próximo (null: acabou ou parou) */
async function step(admin: SupabaseClient, job: Row, secret: string): Promise<number | null> {
  const [{ data: brand, error: be }, { data: who, error: we }] = await Promise.all([
    admin.from("studio_brands").select("id, name, is_base").eq("id", job.brand_id).single(),
    admin.from("profiles").select("role").eq("id", job.owner).single(),
  ]);
  if (be || we) throw new Error(`banco: ${(be ?? we)!.message}`);
  const customer = who?.role === "customer";
  let advanced = true;
  if (customer) advanced = Number((await admin.rpc("kreator_share_level", { p_user: job.owner })).data ?? 0) >= 2;
  const phases = phasesOf(job, !!brand?.is_base && !customer, advanced);
  const save = async (patch: Row) => { Object.assign(job, patch); const { error } = await admin.from("training_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", job.id).eq("status", "running"); if (error) throw new Error(`banco: ${error.message}`); };
  const later = async (ms: number, patch: Row = {}) => { await save({ ...patch, run_after: ms > NAP_MS ? new Date(Date.now() + ms).toISOString() : null }); return ms; };
  const next = () => save({ phase: job.phase + 1, items: null, cursor: 0, single_left: 0, fails: 0, streak: 0, outage: 0 });
  const stop = async (phase: string, error: string, text: string) => { await log(admin, job, "error", phase, `${text} ${error}`); await save({ status: "error", error: error.slice(0, 300), step: text, run_after: null }); return null; };

  let phase = phases[job.phase];
  // fases em lotes sem nada pendente são puladas sem gastar uma chamada
  while (phase && (phase === "observe" || phase === "type")) {
    if (!job.items) {
      const items = await itemsOf(admin, job, phase, job.reread);
      await save({ items, cursor: 0 });
      await log(admin, job, "info", phase, `${items.length} referência(s) para processar.`);
    }
    if (job.cursor < (job.items as string[]).length) break;
    // segunda passada: o que a IA deixou de responder volta mais uma vez
    if (!job.reread && (job.items as string[]).length && !job.result?.pass2?.[phase]) {
      const out = new Set(((job.skipped ?? []) as Row[]).map((s) => s.id));
      const left = (await itemsOf(admin, job, phase, false)).filter((id) => !out.has(id));
      await save({ result: { ...job.result, pass2: { ...(job.result?.pass2 ?? {}), [phase]: true } } });
      if (left.length) { await log(admin, job, "info", phase, `Segunda passada: ${left.length} referência(s) ficaram sem leitura.`); await save({ items: left, cursor: 0, single_left: 0, fails: 0 }); break; }
    }
    await next(); phase = phases[job.phase];
  }
  if (!phase) {
    const n = (job.skipped as Row[] | null)?.length ?? 0;
    await save({ status: "done", pct: 100, step: n ? `Treino concluído. ${n} referência(s) com problema ficaram de fora.` : "Treino concluído.", error: null, run_after: null });
    await log(admin, job, "info", "fim", job.step);
    return null;
  }

  const batched = phase === "observe" || phase === "type";
  // dois treinos não leem a mesma tipografia ao mesmo tempo
  if (phase === "type") {
    const { data: others } = await admin.from("training_jobs").select("id, tool, kind, created_at").eq("brand_id", job.brand_id).eq("status", "running").neq("id", job.id).lt("created_at", job.created_at);
    if ((others ?? []).some((o) => kindOf(o) === kindOf(job))) return await later(60_000, { step: "Esperando outro treino terminar de ler estas mesmas imagens…" });
  }
  const list = (job.items ?? []) as string[];
  const batch = batched ? list.slice(job.cursor, job.cursor + (job.single_left > 0 ? 1 : sizeOf(job, phase))) : [];
  const frac = batched ? job.cursor / Math.max(1, list.length) : 0;
  await save({ pct: Math.min(99, Math.round(((job.phase + frac) / phases.length) * 100)), step: batched ? `${LABEL[phase]} (${Math.min(list.length, job.cursor + batch.length)}/${list.length})…` : `${LABEL[phase]}…`, run_after: null });

  const started = Date.now();
  try {
    const out = await studio(secret, job.owner, callFor(job, phase, batch));
    for (const k of ["doc", "analysis", "reads", "playbook"]) delete out[k];
    const secs = Math.round((Date.now() - started) / 100) / 10;
    if (batched) {
      await log(admin, job, "info", phase, `Lote lido (${job.cursor + batch.length}/${list.length}) em ${secs}s.`);
      await save({ cursor: job.cursor + batch.length, single_left: Math.max(0, job.single_left - batch.length), fails: 0, streak: 0, outage: 0, result: { ...job.result, [`${phase}d`]: Number(job.result?.[`${phase}d`] ?? 0) + batch.length } });
    } else {
      await log(admin, job, "info", phase, `${LABEL[phase]}: pronto em ${secs}s.`);
      await save({ result: { ...job.result, ...(phase === "train" ? out : phase === "profile" ? { typography: out } : { [phase]: out }) } });
      await next();
    }
    return 300;
  } catch (e) {
    const err = e as { message?: string; code?: string; status?: number; detail?: string };
    const message = String(err.message ?? e), code = err.code ?? "";
    const refs = batched ? await describe(admin, job, phase, batch) : undefined;
    const detail = { status: err.status ?? null, code: code || null, detail: err.detail || null, seconds: Math.round((Date.now() - started) / 1000), attempt: job.fails + 1, refs };
    // sem saldo, sem plano ou limite: insistir não resolve; fica guardado onde parou até alguém retomar
    if (FATAL.includes(code) || /insufficient_quota|billing|spend_limit|invalid_api_key|Nenhuma chave/i.test(`${message} ${err.detail ?? ""}`)) { await log(admin, job, "error", phase, message, detail); return await stop(phase, message, "O treino parou. Resolva o motivo e toque em Retomar; ele continua de onde estava."); }
    const fails = job.fails + 1;
    const wait = Math.max(err.status === 429 ? 30_000 : 0, Math.min(120_000, 8_000 * 2 ** (fails - 1)));
    await log(admin, job, "warn", phase, message, detail);
    if (batched) {
      if (batch.length > 1) {
        // o lote que falha duas vezes passa a ser lido uma imagem por vez, para achar a que tem problema
        if (fails >= 2) { await log(admin, job, "warn", phase, `Lendo estas ${batch.length} imagens uma a uma para achar a que falha.`); return await later(2_000, { single_left: batch.length, fails: 0 }); }
        return await later(wait, { fails, step: "Falha momentânea, tentando de novo…" });
      }
      if (fails < 3) return await later(wait, { fails, step: "Falha momentânea, tentando de novo…" });
      const skipped = [...(job.skipped ?? []), { id: batch[0], phase, why: message.slice(0, 160) }];
      const streak = job.streak + 1;
      if (streak >= 5) {
        // várias seguidas: o problema é o serviço, não as imagens; devolve as puladas à fila e espera
        const outage = job.outage + 1;
        if (outage > 8) return await stop(phase, message, "O serviço não respondeu por várias horas. Toque em Retomar para continuar de onde estava.");
        const pause = Math.min(30 * 60_000, 60_000 * 2 ** (outage - 1));
        await log(admin, job, "error", phase, `${streak} falhas seguidas: parece instabilidade do serviço. Nova tentativa em ${Math.round(pause / 60_000)} min, sem perder nada.`);
        return await later(pause, { cursor: Math.max(0, job.cursor - (streak - 1)), skipped: skipped.slice(0, -streak), streak: 0, outage, fails: 0, single_left: streak, step: `O serviço está instável. Tento de novo sozinho em ${Math.round(pause / 60_000)} min.` });
      }
      await log(admin, job, "error", phase, "Referência pulada depois de 3 tentativas.", { refs, why: message });
      return await later(2_000, { cursor: job.cursor + 1, single_left: Math.max(0, job.single_left - 1), fails: 0, streak, skipped });
    }
    // pedido recusado (sem referências, por exemplo): repetir não muda a resposta
    if (fails < ([400, 403, 422].includes(err.status ?? 0) ? 2 : 7)) return await later(wait, { fails, step: `${LABEL[phase]}: tentando de novo…` });
    // a tipografia e os extras não derrubam um treino que já deu certo
    if (phase === "train") return await stop(phase, message, "O treino parou ao escrever o manual. Toque em Retomar.");
    await log(admin, job, "error", phase, "Etapa extra deixada de fora depois de várias tentativas; o treino segue.");
    await next();
    return 2_000;
  }
}

const self = () => Deno.env.get("WORKER_SELF_URL") ?? `${Deno.env.get("SUPABASE_URL")}/functions/v1/training-worker`;
async function kick(secret: string, id: string) {
  try { await fetch(self(), { method: "POST", headers: { "Content-Type": "application/json", "x-agent-secret": secret }, body: JSON.stringify({ action: "tick", job_id: id }), signal: AbortSignal.timeout(8_000) }); }
  catch (e) { console.warn("próximo passo não confirmado", e instanceof Error ? e.message : String(e)); }
}

async function work(id: string, secret: string) {
  const admin = db();
  const { data, error } = await admin.rpc("training_claim", { p_id: id, p_max: MAX_PARALLEL });
  if (error) { console.error("[treino] fila", error.message); return; }
  const job = (data as Row[] | null)?.[0];
  if (!job) return;
  const started = Date.now();
  let wait: number | null = null;
  try { wait = await step(admin, job, secret); }
  // falha do próprio passo (banco, rede): o banco retoma em um minuto
  catch (e) { await log(admin, job, "error", "fila", e instanceof Error ? e.message : String(e)); }
  await admin.from("training_jobs").update({ locked_until: null }).eq("id", id);
  if (wait === null || wait > NAP_MS) return;
  // espera curta dentro desta chamada, se couber no tempo dela; senão o banco acorda o treino
  if (wait > 1_000 && Date.now() - started + wait > 140_000) return;
  await sleep(wait);
  await kick(secret, id);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);
  try {
    const admin = db();
    const body = await req.json() as Row;
    const action = String(body.action ?? "");
    let secret = await secretOf(admin);
    const run = (id: string) => { const p = work(id, secret).catch((e) => console.error("[treino]", e instanceof Error ? e.message : e)); if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(p); };
    if (action === "tick") {
      if (secret.length < 24 || !same(req.headers.get("x-agent-secret") ?? "", secret)) return json({ error: "Não autorizado" }, 401);
      if (!/^[0-9a-f-]{36}$/.test(String(body.job_id ?? ""))) return json({ error: "Pedido inválido" }, 400);
      run(String(body.job_id));
      return json({ ok: true }, 202);
    }
    // daqui para baixo, a pessoa logada
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: me } = await admin.auth.getUser(token);
    if (!me?.user) return json({ error: "Entre na sua conta de novo." }, 401);
    const { data: prof } = await admin.from("profiles").select("role, active").eq("id", me.user.id).single();
    if (!prof?.active) return json({ error: "Sem permissão" }, 403);
    const staff = prof.role === "admin";
    // a equipe treina as pastas da casa; o cliente, só as empresas dele
    const allowed = async (brandId: string) => {
      const { data: b } = await admin.from("studio_brands").select("id, owner_id, is_base").eq("id", brandId).maybeSingle();
      if (!b) return false;
      if (b.owner_id === me.user.id) return true;
      if (!staff) return false;
      if (!b.owner_id || b.is_base) return true;
      const { data: o } = await admin.from("profiles").select("role").eq("id", b.owner_id).maybeSingle();
      return o?.role !== "customer";
    };
    if (action === "start") {
      const tool = String(body.tool ?? ""), brandId = String(body.brand_id ?? "");
      const kind = tool === "typography" ? String(body.kind ?? "") : "";
      if (!TOOLS.includes(tool) || (tool === "typography" && !Object.values(KIND).includes(kind))) return json({ error: "Pedido inválido" }, 400);
      if (!(await allowed(brandId))) return json({ error: "Você não pode treinar esta pasta." }, 403);
      if (!staff && tool !== "carousel" && Number((await admin.rpc("kreator_share_level", { p_user: me.user.id })).data ?? 0) < 2) return json({ error: "O treino da empresa é liberado a partir do plano Studio.", code: "plan_locked" }, 403);
      if (secret.length < 24) {
        await admin.from("settings").upsert({ key: "agent_secret", value: { secret: crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "") } }, { onConflict: "key", ignoreDuplicates: true });
        secret = await secretOf(admin);
      }
      const find = async () => {
        const { data: open } = await admin.from("training_jobs").select("id, tool, kind").eq("brand_id", brandId).in("status", ["queued", "running"]);
        // o treino completo já lê a tipografia: pedir só a tipografia dele acompanha o que está rodando
        return (open ?? []).find((j) => (j.tool === tool && j.kind === kind) || (tool === "typography" && KIND[j.tool] === kind));
      };
      let job: Row | undefined = await find();
      const already = !!job;
      if (!job) {
        const made = await admin.from("training_jobs").insert({ brand_id: brandId, tool, kind, reread: body.reread === true, owner: me.user.id }).select("id").maybeSingle();
        job = made.data ?? await find();
        if (!job) { console.error("training-worker start", made.error?.message); return json({ error: "Não consegui começar o treino. Tente de novo." }, 500); }
        if (made.data) await log(admin, job, "info", "início", `Treino pedido (${tool}${kind ? ` · ${kind}` : ""}${body.reread === true ? " · relendo tudo" : ""}).`);
      }
      run(job.id);
      return json({ ok: true, job_id: job.id, already });
    }
    if (action === "cancel" || action === "resume") {
      const { data: job } = await admin.from("training_jobs").select("id, brand_id, status").eq("id", String(body.job_id ?? "")).maybeSingle();
      if (!job || !(await allowed(job.brand_id))) return json({ error: "Treino não encontrado." }, 404);
      if (action === "cancel") {
        await admin.from("training_jobs").update({ status: "canceled", step: "Parado por você. O que já foi lido ficou guardado.", locked_until: null, run_after: null, updated_at: new Date().toISOString() }).eq("id", job.id).in("status", ["queued", "running", "error"]);
        await log(admin, job, "info", "fila", "Treino parado pela pessoa.");
        return json({ ok: true });
      }
      const { data: back, error } = await admin.from("training_jobs").update({ status: "queued", error: null, fails: 0, streak: 0, outage: 0, locked_until: null, run_after: null, step: "Retomando de onde parou…", owner: me.user.id, updated_at: new Date().toISOString() }).eq("id", job.id).in("status", ["error", "canceled"]).select("id");
      if (error) return json({ error: "Já existe um treino deste tipo rodando." }, 409);
      if (back?.length) { await log(admin, job, "info", "fila", "Treino retomado."); run(job.id); }
      return json({ ok: true });
    }
    return json({ error: "Ação desconhecida" }, 400);
  } catch (e) {
    console.error("training-worker", e instanceof Error ? e.message : e);
    return json({ error: "Não consegui agora. Tente de novo." }, 500);
  }
});

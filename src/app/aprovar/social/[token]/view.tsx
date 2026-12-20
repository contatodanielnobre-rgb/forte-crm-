"use client";
/* Página de aprovação que o cliente abre pelo link (padrão "Desafio ROTAXPRESS"):
   cabeçalho da Forte Company, os conteúdos da etapa (roteiros, ou artes + legendas) e o registro de aprovação,
   com Aprovado/Ajustar em cada item, identificação de quem avalia e o resumo para mandar pelo WhatsApp.
   Tudo fica salvo no CRM e a equipe recebe o aviso no sininho. */
import * as React from "react";
import { COMMENT_MAX, itemName, KIND_LABEL, KIND_PLURAL, KINDS, reviewSummary, type Kind, type PublicCampaign, type PublicItem, type Stage } from "@/lib/social/shared";
import { submitReviewAction } from "./actions";

type Pick = "" | "APROVADO" | "AJUSTE";
type Answers = Record<string, { decision: Pick; comment: string }>;

const fromData = (d: PublicCampaign): Answers =>
  Object.fromEntries(d.items.map((i) => [i.id, { decision: i.decision === "PENDENTE" ? "" : i.decision, comment: i.decision === "AJUSTE" ? i.comment ?? "" : "" }]));

export function SocialReview({ token, initial, staff, start }: { token: string; initial: PublicCampaign; staff: boolean; start: Stage }) {
  const [data, setData] = React.useState(initial);
  const [stage, setStage] = React.useState<Stage>(start);
  const [answers, setAnswers] = React.useState<Answers>(() => fromData(initial));
  const [name, setName] = React.useState(initial.reviewer?.name ?? "");
  const [contact, setContact] = React.useState(initial.reviewer?.contact ?? "");
  const [general, setGeneral] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [summary, setSummary] = React.useState<{ text: string; saved: boolean } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const formRef = React.useRef<HTMLElement>(null);
  const doneRef = React.useRef<HTMLDivElement>(null);

  const list = data.items.filter((i) => i.stage === stage);
  const has = (s: Stage) => data.items.some((i) => i.stage === s);
  const entrega = stage === "ENTREGA";
  const ok = list.filter((i) => answers[i.id]?.decision === "APROVADO").length;
  const adj = list.filter((i) => answers[i.id]?.decision === "AJUSTE").length;
  const sent = entrega ? data.sentAt.delivery : data.sentAt.script;
  // o que ainda espera avaliação vem primeiro; os grupos já aprovados ficam no fim, apagados, só para consulta
  const groups = KINDS.map((k) => ({ kind: k, items: list.filter((i) => i.kind === k) })).filter((g) => g.items.length)
    .sort((a, b) => Number(a.items.every((i) => i.decision === "APROVADO")) - Number(b.items.every((i) => i.decision === "APROVADO")));
  const registered = list.length > 0 && list.every((i) => i.decision !== "PENDENTE") && data.reviewer;

  const set = (id: string, patch: Partial<Answers[string]>) => setAnswers((a) => ({ ...a, [id]: { ...{ decision: "" as Pick, comment: "" }, ...a[id], ...patch } }));
  const allOk = () => setAnswers((a) => ({ ...a, ...Object.fromEntries(list.map((i) => [i.id, { decision: "APROVADO" as Pick, comment: "" }])) }));

  function switchStage(s: Stage) { setStage(s); setSummary(null); setError(null); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim(), c = contact.trim();
    const missing = list.find((i) => !answers[i.id]?.decision);
    const empty = list.find((i) => answers[i.id]?.decision === "AJUSTE" && (answers[i.id]?.comment ?? "").trim().length < 3);
    const msg = n.length < 2 || c.length < 5 ? "Preencha seu nome e o e-mail ou telefone."
      : missing ? "Marque cada conteúdo como Aprovado ou Ajustar (ou use o botão Marcar todos como aprovados)."
      : empty ? `Descreva a alteração de "${itemName(empty)}".` : null;
    setError(msg);
    if (msg) return;
    setBusy(true);
    const payload = list.map((i) => ({ itemId: i.id, decision: answers[i.id].decision as "APROVADO" | "AJUSTE", comment: answers[i.id].decision === "AJUSTE" ? answers[i.id].comment.trim() : "" }));
    const res = await submitReviewAction(token, stage, payload, { name: n, contact: c }, general);
    setBusy(false);
    if (res.error && !/salvar agora/.test(res.error)) { setError(res.error); return; }
    if (res.data) { setData(res.data); setAnswers(fromData(res.data)); }
    const text = reviewSummary(data, stage, { name: n, contact: c }, list.map((i) => ({ ...i, decision: answers[i.id].decision, comment: answers[i.id].comment.trim() })), general.trim(), new Date());
    setSummary({ text, saved: !!res.data });
    setCopied(false);
    requestAnimationFrame(() => doneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function copy() {
    if (!summary) return;
    try { await navigator.clipboard.writeText(summary.text); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <div className="fx" data-testid="social-review">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&display=swap" precedence="default" />
      <style>{CSS}</style>
      <header>
        <div className="wrap top">
          <div className="hrow">
            <div className="logo">
              <svg viewBox="0 0 48 48" aria-hidden><rect width="48" height="48" rx="10" fill="#E10600" /><path d="M15 11h20v6H22v6h11v6H22v8h-7z" fill="#fff" /></svg>
              <div><b>FORTE COMPANY</b><span>Marketing e Vendas</span></div>
            </div>
            {staff && <span className="staff">Você está vendo como cliente</span>}
          </div>
          <h1><Title name={data.name} client={data.clientName} /></h1>
          <p className="sub">{entrega
            ? "Confira as artes e as legendas de cada post e registre sua aprovação ou os ajustes necessários."
            : "Leia o roteiro de cada conteúdo e registre sua aprovação ou os ajustes necessários."}</p>
          <div className="info">
            <div><small>Cliente</small><strong>{data.clientName}</strong></div>
            <div><small>Campanha</small><strong>{data.name}</strong></div>
            <div><small>Material</small><strong>{materialText(list, entrega)}</strong></div>
            <div><small>Atendimento</small><strong>{data.responsible ? `${data.responsible} · Social Mídia` : "Forte Company · Social Mídia"}</strong></div>
            {sent && <div><small>Enviado para aprovação</small><strong>{new Date(sent).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" })}</strong></div>}
          </div>
          {has("ROTEIRO") && has("ENTREGA") && (
            <div className="tabs" role="tablist">
              {(["ROTEIRO", "ENTREGA"] as Stage[]).map((s) => (
                <button key={s} role="tab" aria-selected={stage === s} className={stage === s ? "on" : ""} onClick={() => switchStage(s)} data-testid={`tab-${s}`}>
                  {s === "ROTEIRO" ? "1. Roteiros" : "2. Artes e legendas"}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <main className="wrap">
        {!list.length ? (
          <section className="card"><p className="lead" style={{ margin: 0, textAlign: "center" }}>Nada para aprovar nesta etapa ainda. A Forte Company avisa quando estiver pronto.</p></section>
        ) : (
          <>
            {data.notice && <div className="card notice"><div className="hint" style={{ margin: 0 }}><b>Antes de publicar:</b> {data.notice}</div></div>}
            {groups.map((g) => {
              const done = g.items.every((i) => i.decision === "APROVADO");
              return (
                <section key={g.kind} className="card" data-testid={`group-${g.kind}`} data-done={done ? 1 : 0}>
                  {done && <div className="dn">✅ {KIND_PLURAL[g.kind].toUpperCase()} · JÁ AVALIADOS E APROVADOS</div>}
                  <div className={done ? "fade" : undefined}>
                    <div className="step"><i>{entrega ? KIND_PLURAL[g.kind].toUpperCase() : `ROTEIROS · ${KIND_PLURAL[g.kind].toUpperCase()}`}</i><h2>{groupTitle(g.kind, entrega)}</h2></div>
                    <p className="lead">{done ? `${g.items.length === 1 ? "Este conteúdo já foi avaliado e aprovado" : `Os ${g.items.length} conteúdos abaixo já foram avaliados e aprovados`}. Ficam aqui só para consulta.` : groupLead(g.kind, entrega)}</p>
                    {entrega && g.kind === "REELS"
                      ? <div className="rg">{g.items.map((i) => <Content key={i.id} item={i} n={list.indexOf(i)} />)}</div>
                      : g.items.map((i) => <Content key={i.id} item={i} n={list.indexOf(i)} />)}
                  </div>
                </section>
              );
            })}

            <section className="card" id="formcard" ref={formRef}>
              <div className="step"><i>REGISTRO</i><h2>Registro de aprovação</h2></div>
              {registered && !summary && (
                <div className="hint okhint" data-testid="social-finished">
                  Avaliação registrada por <b>{data.reviewer!.name}</b> em {new Date(data.reviewer!.at).toLocaleDateString("pt-BR")}.
                  {list.some((i) => i.decision === "AJUSTE") ? " A equipe da Forte já está cuidando dos ajustes." : " Tudo aprovado!"} Se quiser, mude abaixo e registre de novo.
                </div>
              )}
              {!summary ? (
                <form onSubmit={submit} noValidate>
                  <fieldset>
                    <legend>1. Identificação do cliente</legend>
                    <div className="grid2">
                      <div className="full"><input type="text" value={data.clientName} readOnly aria-label="Empresa" /></div>
                      <div><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome de quem está avaliando" autoComplete="name" maxLength={120} data-testid="rev-name" /></div>
                      <div><input type="text" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="E-mail ou telefone" autoComplete="email" maxLength={120} data-testid="rev-contact" /></div>
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend>2. Avaliação por {entrega ? "post" : "roteiro"} <small>(marque cada um como aprovado ou com ajustes)</small></legend>
                    <div className="hint" style={{ margin: "0 0 14px" }}>Para cada {entrega ? "post" : "roteiro"}, escolha <b>Aprovado</b> ou <b>Ajustar</b>. Se escolher Ajustar, descreva o que mudar: quanto mais detalhado, mais assertiva será nossa revisão.</div>
                    <button className="btn ghost allok" type="button" onClick={allOk} data-testid="all-ok">✅ MARCAR TODOS COMO APROVADOS</button>
                    <div className="cnt">{ok} aprovado(s) · {adj} com ajustes · {list.length - ok - adj} sem avaliação</div>
                    {list.map((i, n) => {
                      const a = answers[i.id] ?? { decision: "", comment: "" };
                      return (
                        <div key={i.id} className={`vc ${a.decision === "APROVADO" ? "st-ok" : a.decision === "AJUSTE" ? "st-adj" : ""}`} data-testid="social-week" data-decision={a.decision || "PENDENTE"}>
                          <div className="row">
                            <span className="nm">{label(i, n)}</span>
                            <div className="sts">
                              <label className={`ok ${a.decision === "APROVADO" ? "on" : ""}`}><input type="radio" name={`st-${i.id}`} checked={a.decision === "APROVADO"} onChange={() => set(i.id, { decision: "APROVADO" })} data-testid="approve" />✅ Aprovado</label>
                              <label className={`adj ${a.decision === "AJUSTE" ? "on" : ""}`}><input type="radio" name={`st-${i.id}`} checked={a.decision === "AJUSTE"} onChange={() => set(i.id, { decision: "AJUSTE" })} data-testid="ask-change" />✏️ Ajustar</label>
                            </div>
                          </div>
                          {a.decision === "AJUSTE" && (
                            <textarea autoFocus value={a.comment} maxLength={COMMENT_MAX} onChange={(e) => set(i.id, { comment: e.target.value })} placeholder={`${label(i, n)}: descreva o que precisa ser alterado`} data-testid="change-text" />
                          )}
                        </div>
                      );
                    })}
                    <div className="vc on">
                      <div className="row"><span className="nm">Outros / observações gerais (opcional)</span></div>
                      <textarea value={general} maxLength={COMMENT_MAX} onChange={(e) => setGeneral(e.target.value)} placeholder="Observações gerais (opcional)" />
                    </div>
                  </fieldset>
                  {error && <p className="err" role="alert">{error}</p>}
                  <button className="btn" type="submit" disabled={busy} data-testid="send-review">{busy ? "REGISTRANDO…" : "REGISTRAR MINHA AVALIAÇÃO"}</button>
                </form>
              ) : (
                <div className="done" ref={doneRef} data-testid="social-done">
                  <div className="ok">✓</div>
                  <h3>{summary.saved ? "Avaliação registrada" : "Falta só enviar o resumo"}</h3>
                  <p>{summary.saved
                    ? "Sua decisão ficou salva no histórico da Forte Company, e a equipe já foi avisada. Se preferir, envie também o resumo abaixo pelo WhatsApp."
                    : "Não foi possível salvar automaticamente. Envie o resumo abaixo pelo WhatsApp para que a Forte registre e avance."}</p>
                  <pre>{summary.text}</pre>
                  <div className="actions">
                    <a className="btn dark" href={`https://wa.me/?text=${encodeURIComponent(summary.text)}`} target="_blank" rel="noopener noreferrer">ENVIAR RESUMO PELO WHATSAPP</a>
                    <button className="btn ghost" type="button" onClick={copy}>{copied ? "COPIADO ✓" : "COPIAR RESUMO"}</button>
                  </div>
                  <button className="back" type="button" onClick={() => { setSummary(null); requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth" })); }}>Mudar minha avaliação</button>
                </div>
              )}
            </section>
          </>
        )}
        <footer>Tudo que produzimos, enviamos, ajustamos e aprovamos tem registro. · <b>Forte Company</b></footer>
      </main>
    </div>
  );
}

const label = (i: PublicItem, n: number) => i.title?.trim() || `${i.stage === "ROTEIRO" ? `Roteiro · ${KIND_LABEL[i.kind]}` : KIND_LABEL[i.kind]} ${n + 1} · Semana ${i.week}`;

function materialText(list: PublicItem[], entrega: boolean) {
  if (!entrega) return `${list.length} ${list.length === 1 ? "roteiro" : "roteiros"}`;
  const parts = KINDS.map((k) => [k, list.filter((i) => i.kind === k).length] as const).filter(([, n]) => n);
  return parts.map(([k, n]) => `${n} ${n === 1 ? KIND_LABEL[k].toLowerCase() : KIND_PLURAL[k].toLowerCase()}`).join(" · ") || "—";
}
const groupTitle = (k: Kind, entrega: boolean) => !entrega ? `Roteiros de ${KIND_PLURAL[k].toLowerCase()}` : k === "REELS" ? "Vídeos editados" : k === "CARROSSEL" ? "Artes dos carrosséis" : "Artes dos posts";
const groupLead = (k: Kind, entrega: boolean) => !entrega ? "Leia cada roteiro com calma. No registro abaixo, marque cada um como aprovado ou com ajustes."
  : k === "REELS" ? "Assista a cada vídeo com atenção antes de registrar sua aprovação."
    : k === "CARROSSEL" ? "Arraste para o lado para ver os slides. As legendas estão logo abaixo de cada arte."
      : "Confira cada arte e a legenda logo abaixo dela.";

/** destaca o nome do cliente no título, como em "DESAFIO ROTAXPRESS" */
function Title({ name, client }: { name: string; client: string }) {
  const at = client ? name.toLowerCase().indexOf(client.toLowerCase()) : -1;
  if (at < 0) return <>{name.toUpperCase()}</>;
  return <>{name.slice(0, at).toUpperCase()}<em>{name.slice(at, at + client.length).toUpperCase()}</em>{name.slice(at + client.length).toUpperCase()}</>;
}

function Content({ item: i, n }: { item: PublicItem; n: number }) {
  const entrega = i.stage === "ENTREGA";
  if (entrega && i.kind === "REELS") {
    return (
      <div className="rv">
        <div className="ct">{label(i, n)}</div>
        {i.content && <div className="cm">{i.content}</div>}
        {i.media.map((m, k) => m.video
          ? <video key={k} src={`${m.url}#t=0.1`} controls playsInline preload="metadata" />
          // eslint-disable-next-line @next/next/no-img-element
          : <img key={k} src={m.url} alt={label(i, n)} loading="lazy" />)}
        {i.caption && <div className="hint cap"><b>Legenda sugerida</b><br />{i.caption}</div>}
        {i.driveUrl && <a className="btn dark drive" href={i.driveUrl} target="_blank" rel="noopener noreferrer" data-testid="drive-link">ABRIR NO DRIVE ↗</a>}
      </div>
    );
  }
  return (
    <div className="item">
      <div className="ct">{label(i, n).toUpperCase()}</div>
      {entrega ? (
        <>
          {i.content && <div className="cm">{i.content}</div>}
          {i.media.length > 0 && (
            <div className="cs">
              {i.media.map((m, k) => m.video
                ? <video key={k} src={m.url} controls playsInline preload="metadata" style={{ aspectRatio: `${m.width}/${m.height}` }} />
                // eslint-disable-next-line @next/next/no-img-element
                : <img key={k} src={m.url} alt={`${label(i, n)} · ${k + 1}`} loading="lazy" style={{ aspectRatio: `${m.width}/${m.height}` }} />)}
            </div>
          )}
          {i.caption && <div className="hint cap"><b>Legenda sugerida</b><br />{i.caption}</div>}
          {i.driveUrl && <a className="btn dark auto drive" href={i.driveUrl} target="_blank" rel="noopener noreferrer" data-testid="drive-link">🎬 ACESSAR NO GOOGLE DRIVE ↗</a>}
        </>
      ) : (
        i.content && <div className="script">{i.content}</div>
      )}
    </div>
  );
}

const CSS = `
.fx{--red:#E10600;--red2:#B80500;--black:#0A0A0A;--ink:#141414;--gray:#6B6B6B;--line:#E6E6E6;--bg:#F5F5F5;min-height:100dvh;font-family:Montserrat,system-ui,sans-serif;background:var(--bg);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased;color-scheme:light}
.fx *{box-sizing:border-box}
.fx header{background:var(--black);color:#fff;position:relative;overflow:hidden}
.fx header:before{content:"";position:absolute;right:-120px;top:-120px;width:420px;height:420px;background:radial-gradient(circle,rgba(225,6,0,.55),transparent 65%)}
.fx header:after{content:"";position:absolute;left:0;right:0;bottom:0;height:5px;background:var(--red)}
.fx .wrap{max-width:860px;margin:0 auto;padding:0 20px;position:relative}
.fx .top{padding:34px 20px 30px}
.fx .hrow{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.fx .logo{display:flex;align-items:center;gap:14px}
.fx .logo svg{width:46px;height:46px;flex:none}
.fx .logo b{display:block;font-weight:900;letter-spacing:.14em;font-size:20px;line-height:1.1}
.fx .logo span{display:block;font-weight:500;letter-spacing:.2em;font-size:10.5px;color:#cfcfcf;text-transform:uppercase}
.fx .staff{background:#FDE68A;color:#78350F;font-size:12px;font-weight:700;padding:5px 12px;border-radius:99px}
.fx h1{font-weight:900;font-size:clamp(28px,6vw,44px);line-height:1.08;margin:30px 0 12px;letter-spacing:-.01em}
.fx h1 em{font-style:normal;color:var(--red)}
.fx .sub{max-width:640px;color:#d8d8d8;font-size:15px;margin:0}
.fx .info{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:26px}
.fx .info div{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px 14px}
.fx .info small{display:block;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#bdbdbd;font-weight:600}
.fx .info strong{font-size:14.5px;font-weight:700}
.fx .tabs{display:flex;gap:8px;margin-top:20px;flex-wrap:wrap}
.fx .tabs button{font:inherit;font-weight:800;font-size:13px;letter-spacing:.04em;padding:9px 16px;border-radius:99px;border:1.5px solid rgba(255,255,255,.3);background:transparent;color:#fff;cursor:pointer}
.fx .tabs button.on{background:var(--red);border-color:var(--red)}
.fx main{padding:28px 20px 60px}
.fx .card{background:#fff;border-radius:18px;padding:26px;margin-bottom:22px;box-shadow:0 2px 14px rgba(0,0,0,.05);border:1px solid var(--line)}
.fx .step{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.fx .step i{font-style:normal;background:var(--red);color:#fff;font-weight:800;font-size:12px;letter-spacing:.1em;padding:5px 10px;border-radius:999px}
.fx .step h2{font-size:20px;font-weight:800;margin:0}
.fx .lead{color:var(--gray);font-size:14.5px;margin:0 0 18px}
.fx .btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;background:var(--red);color:#fff;text-decoration:none;font-weight:800;letter-spacing:.04em;font-size:15px;padding:16px 26px;border-radius:12px;border:0;cursor:pointer;font-family:inherit;transition:transform .15s,background .15s;width:100%}
.fx .btn:hover{background:var(--red2);transform:translateY(-1px)}
.fx .btn:disabled{opacity:.6;cursor:wait}
.fx .btn.dark{background:var(--black)}.fx .btn.dark:hover{background:#222}
.fx .btn.ghost{background:#fff;color:var(--ink);border:2px solid var(--ink)}.fx .btn.ghost:hover{background:#f2f2f2}
@media(min-width:600px){.fx .btn.auto{width:auto}}
.fx fieldset{border:0;padding:0;margin:0 0 24px}
.fx legend{font-weight:800;font-size:14px;margin-bottom:10px;display:block;padding:0}
.fx legend small{font-weight:500;color:var(--gray)}
.fx .grid2{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:600px){.fx .grid2{grid-template-columns:1fr 1fr}.fx .grid2 .full{grid-column:1/-1}}
.fx input[type=text],.fx textarea{width:100%;font:inherit;font-size:15px;padding:13px 14px;border:1.5px solid #d4d4d4;border-radius:10px;background:#fff;color:var(--ink)}
.fx input[readonly]{background:#FAFAFA;color:#555}
.fx input[type=text]:focus,.fx textarea:focus{outline:none;border-color:var(--red);box-shadow:0 0 0 3px rgba(225,6,0,.15)}
.fx textarea{min-height:90px;resize:vertical}
.fx .item{margin-bottom:22px}
.fx .ct{font-weight:800;font-size:15px;margin:18px 0 4px}
.fx .cm{color:var(--gray);font-size:13px;margin-bottom:8px;white-space:pre-wrap}
.fx .script{white-space:pre-wrap;background:#FAFAFA;border:1px solid var(--line);border-radius:12px;padding:16px;font-size:14.5px;color:#222}
.fx .cs{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:10px;-webkit-overflow-scrolling:touch}
.fx .cs img,.fx .cs video{height:clamp(300px,90vw,520px);width:auto;max-width:none;border-radius:12px;scroll-snap-align:start;flex:none;border:1px solid var(--line);background:#000;object-fit:contain}
.fx .cs img{background:#fff}
.fx .hint{background:#FAFAFA;border-left:4px solid var(--red);padding:12px 14px;border-radius:0 10px 10px 0;font-size:13.5px;color:#444;margin:10px 0 0}
.fx .hint.cap{white-space:pre-wrap;margin:10px 0 0}
.fx .hint.okhint{border-color:#1b9e4b;background:#F1FBF4;margin:0 0 18px}
.fx .drive{margin-top:12px}
.fx .vc{border:1.5px solid #d9d9d9;border-radius:12px;margin-bottom:10px;overflow:hidden;transition:.15s}
.fx .vc textarea{display:block;margin:0 16px 14px;width:calc(100% - 32px)}
.fx .vc.st-ok{border-color:#1b9e4b;background:#F1FBF4}
.fx .vc.st-adj{border-color:var(--red);background:#FFF3F2}
.fx .vc .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 16px}
.fx .vc .nm{font-weight:700;font-size:15px}
.fx .vc .sts{display:flex;gap:8px}
.fx .vc .sts label{display:inline-flex;gap:6px;align-items:center;padding:8px 12px;border:1.5px solid #d9d9d9;border-radius:99px;cursor:pointer;font-size:13.5px;font-weight:700;background:#fff}
.fx .vc .sts input{position:absolute;opacity:0;pointer-events:none}
.fx .vc .sts label.ok.on{background:#1b9e4b;border-color:#1b9e4b;color:#fff}
.fx .vc .sts label.adj.on{background:var(--red);border-color:var(--red);color:#fff}
.fx .allok{margin:0 0 14px}
.fx .cnt{font-size:13.5px;color:#444;margin:0 0 12px;font-weight:700}
.fx .err{color:var(--red2);font-weight:700;font-size:14px;margin:0 0 14px}
.fx .done{text-align:center}
.fx .done .ok{width:64px;height:64px;border-radius:50%;background:var(--red);color:#fff;font-size:34px;display:grid;place-items:center;margin:0 auto 14px;font-weight:900}
.fx .done h3{font-size:22px;font-weight:900;margin:0 0 6px}
.fx .done p{color:var(--gray);font-size:14.5px;margin:0 0 16px}
.fx pre{white-space:pre-wrap;text-align:left;background:#FAFAFA;border:1px solid var(--line);border-radius:10px;padding:14px;font:13px/1.5 ui-monospace,Menlo,monospace;margin:14px 0}
.fx .actions{display:grid;gap:10px}
@media(min-width:600px){.fx .actions{grid-template-columns:1fr 1fr}}
.fx .back{margin-top:14px;background:none;border:0;font:inherit;font-size:13.5px;font-weight:700;color:var(--gray);text-decoration:underline;cursor:pointer}
.fx .rg{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:18px}
.fx .rv video,.fx .rv img{width:100%;max-width:300px;aspect-ratio:9/16;border-radius:12px;background:#000;display:block;object-fit:cover}
.fx .rv .ct{margin-top:0}
.fx .fade{opacity:.5;filter:grayscale(.55) brightness(1.06);transition:.2s}.fx .fade:hover{opacity:.85;filter:none}
.fx .dn{display:inline-flex;align-items:center;gap:6px;background:#1b9e4b;color:#fff;font-weight:800;font-size:12px;letter-spacing:.06em;padding:5px 12px;border-radius:99px;margin:0 0 14px}
.fx .card.notice{padding:16px 18px}
.fx footer{text-align:center;color:var(--gray);font-size:12px;padding:0 0 40px}
.fx footer b{color:var(--red)}
`;

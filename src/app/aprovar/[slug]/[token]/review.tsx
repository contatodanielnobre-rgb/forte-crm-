"use client";
/* A revisão do cliente: um carrossel por vez, passando os slides para o lado. Ele marca o slide de que não gostou
   (dizendo o motivo), aprova o carrossel depois de ver todos e, no fim, finaliza. Cada marcação é salva na hora. */
import * as React from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCheck, ChevronLeft, ChevronRight, Eye, History, LayoutGrid, Loader2, Maximize2, PencilLine, RefreshCw, Send, Sparkles, ThumbsDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMMENT_MAX, commentProblem, slideLabel, type PublicApproval, type PublicSlide } from "@/lib/approvals/shared";
import { Brand, Unavailable } from "./parts";
import { Media } from "@/components/approval-media";

type Screen = "welcome" | "review" | "summary" | "done";
interface Carousel { n: number; title: string | null; caption: string | null; slides: PublicSlide[] }

const group = (slides: PublicSlide[]): Carousel[] => {
  const map = new Map<number, Carousel>();
  for (const s of slides) {
    const c = map.get(s.carousel) ?? { n: s.carousel, title: s.carouselTitle, caption: s.caption, slides: [] };
    c.slides.push(s); map.set(s.carousel, c);
  }
  return [...map.values()].sort((a, b) => a.n - b.n);
};
const answered = (c: Carousel) => c.slides.every((s) => s.decision !== "PENDENTE");
/** na reaprovação o cliente passa só pelo que voltou ajustado (a não ser que peça para ver tudo) */
const onlyChanged = (slides: PublicSlide[]) => slides.filter((s) => s.changed);
const changesOf = (list: PublicSlide[]) => list.filter((s) => s.decision === "AJUSTE");
const ratio = (s: PublicSlide) => (s.width && s.height ? s.width / s.height : 4 / 5);

const solid = "inline-flex h-[52px] lg:h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-brand px-5 text-[16px] font-semibold text-white shadow-[0_14px_30px_-14px_rgba(217,30,58,.9)] transition hover:bg-brand-600 active:scale-[.98] disabled:pointer-events-none disabled:bg-zinc-200 disabled:text-zinc-400 disabled:shadow-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30";
const light = "inline-flex h-12 items-center justify-center gap-2 rounded-2xl border bg-white px-4 text-[14.5px] font-semibold transition active:scale-[.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20";

export function Review({ token, initial, staff }: { token: string; initial: PublicApproval; staff: boolean }) {
  const [data, setData] = React.useState(initial);
  const [showAll, setShowAll] = React.useState(false);
  const [gallery, setGallery] = React.useState(false);
  const [old, setOld] = React.useState(false);
  const focus = data.again && !showAll;
  const full = React.useMemo(() => group(data.slides), [data.slides]);
  const carousels = React.useMemo(() => (focus ? group(onlyChanged(data.slides)) : full), [data.slides, focus, full]);
  const many = full.length > 1;
  const total = data.slides.length, replied = data.slides.filter((s) => s.decision !== "PENDENTE").length;
  const changedList = onlyChanged(data.slides), checked = changedList.filter((s) => s.decision !== "PENDENTE").length;
  const sizeOf = (n: number) => full.find((c) => c.n === n)?.slides.length ?? 0;
  const first = Math.max(0, carousels.findIndex((c) => !answered(c)));
  const [screen, setScreen] = React.useState<Screen>(initial.status !== "AGUARDANDO" ? "done" : initial.slides.every((s) => s.decision !== "PENDENTE") ? "summary" : !initial.again && initial.slides.every((s) => s.decision === "PENDENTE") ? "welcome" : "review");
  const [pos, setPos] = React.useState(() => ({ c: first, s: initial.again ? Math.max(0, carousels[first]?.slides.findIndex((x) => x.decision === "PENDENTE") ?? 0) : 0, dir: 1 }));
  const [seen, setSeen] = React.useState<Set<string>>(() => new Set(initial.slides.filter((s) => s.decision !== "PENDENTE").map((s) => s.id)));
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [writing, setWriting] = React.useState<string | null>(null);
  const [shake, setShake] = React.useState(0);
  const [busy, setBusy] = React.useState<null | "ok" | "change" | "carousel" | "end">(null);
  const [error, setError] = React.useState<{ text: string; reload?: boolean } | null>(null);
  const [zoom, setZoom] = React.useState(false);
  const area = React.useRef<HTMLTextAreaElement>(null);
  const swipe = React.useRef<number | null>(null);
  const timer = React.useRef(0);

  const car = carousels[Math.min(pos.c, carousels.length - 1)];
  const slide = car?.slides[Math.min(pos.s, car.slides.length - 1)];
  const seenCount = car?.slides.filter((s) => seen.has(s.id)).length ?? 0;
  const allSeen = !!car && seenCount === car.slides.length;

  const go = React.useCallback((c: number, s: number, dir: number) => { window.clearTimeout(timer.current); setWriting(null); setError(null); setOld(false); setPos({ c, s, dir }); }, []);
  const step = React.useCallback((d: number) => {
    if (!car) return;
    const s = pos.s + d;
    if (s >= 0 && s < car.slides.length) go(pos.c, s, d);
  }, [car, pos, go]);

  // o slide na tela conta como visto; os vizinhos já vão carregando
  React.useEffect(() => {
    if (screen !== "review" || !slide) return;
    setSeen((old) => (old.has(slide.id) ? old : new Set(old).add(slide.id)));
    [car.slides[pos.s + 1], car.slides[pos.s - 1]].forEach((n) => { if (n && n.kind !== "VIDEO") new Image().src = n.src; });
    document.getElementById(`thumb-${slide.id}`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [screen, slide?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setZoom(false); setGallery(false); }
      if (screen !== "review" || gallery || /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [screen, step, gallery]);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const apply = React.useCallback((next: PublicApproval) => { setData(next); if (next.status !== "AGUARDANDO") setScreen("done"); }, []);
  const post = React.useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/aprovar/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || "Não consegui salvar. Confira a internet e tente de novo."), { status: r.status });
    return j as PublicApproval;
  }, [token]);
  const run = async (kind: NonNullable<typeof busy>, body: Record<string, unknown>) => {
    setBusy(kind); setError(null);
    try { const next = await post({ ...body, round: data.round }); apply(next); return next; }
    catch (e) { const err = e as Error & { status?: number }; setError({ text: err.message, reload: err.status === 409 || err.status === 404 || err.status === 410 }); return null; }
    finally { setBusy(null); }
  };

  // avisa que o cliente abriu; e, ao voltar para a aba, busca o que mudou
  React.useEffect(() => {
    if (initial.status === "AGUARDANDO") void post({ action: "abrir" }).catch(() => null);
    const back = async () => { if (document.visibilityState !== "visible") return; const r = await fetch(`/api/aprovar/${token}`, { cache: "no-store" }).catch(() => null); if (r?.ok) apply(await r.json()); };
    document.addEventListener("visibilitychange", back); return () => document.removeEventListener("visibilitychange", back);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** abre um slide específico; se ele não está na lista "só o que mudou", passa a mostrar tudo */
  const openSlide = (id: string, all = showAll) => {
    const wide = all || !data.again || !data.slides.find((s) => s.id === id)?.changed;
    const list = wide ? full : group(onlyChanged(data.slides));
    const c = Math.max(0, list.findIndex((x) => x.slides.some((s) => s.id === id)));
    if (data.again) setShowAll(wide);
    go(c, Math.max(0, list[c].slides.findIndex((s) => s.id === id)), 1);
    setGallery(false); setScreen("review"); window.scrollTo({ top: 0 });
  };
  const afterCarousel = (next: PublicApproval) => {
    const list = group(focus ? onlyChanged(next.slides) : next.slides);
    const after = list.findIndex((c, i) => i > pos.c && !answered(c)), any = list.findIndex((c) => !answered(c));
    const target = after >= 0 ? after : any;
    if (target >= 0) { go(target, 0, 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else { setScreen("summary"); window.scrollTo({ top: 0 }); }
  };

  const approveSlide = async () => {
    if (!slide || busy) return;
    const next = await run("ok", { action: "marcar", slideId: slide.id, decision: "APROVADO" });
    if (!next) return;
    setWriting(null); setOld(false);
    // mostra o carimbo e segue para o próximo
    if (pos.s < car.slides.length - 1) timer.current = window.setTimeout(() => go(pos.c, pos.s + 1, 1), 650);
  };
  const openChange = () => {
    if (!slide) return;
    window.clearTimeout(timer.current);
    setOld(false);
    setDrafts((d) => ({ ...d, [slide.id]: d[slide.id] ?? slide.comment ?? "" })); setWriting(slide.id);
    window.setTimeout(() => area.current?.focus({ preventScroll: false }), 380);
  };
  const sendChange = async () => {
    if (!slide || busy) return;
    const text = (drafts[slide.id] ?? "").trim();
    if (commentProblem(text)) { setShake((n) => n + 1); area.current?.focus(); return; }
    const next = await run("change", { action: "marcar", slideId: slide.id, decision: "AJUSTE", comment: text });
    if (!next) return;
    setWriting(null);
    if (pos.s < car.slides.length - 1) timer.current = window.setTimeout(() => go(pos.c, pos.s + 1, 1), 900);
  };
  const approveCarousel = async () => {
    if (!car || busy) return;
    // um motivo escrito e ainda não enviado não pode se perder com a aprovação
    const open = car.slides.find((s) => writing === s.id && (drafts[s.id] ?? "").trim() && (drafts[s.id] ?? "").trim() !== (s.comment ?? ""));
    if (open) { setError({ text: "Você escreveu um ajuste e ainda não enviou. Toque em “Enviar ajuste” ou em cancelar." }); return; }
    window.clearTimeout(timer.current);
    const next = await run("carousel", { action: "carrossel", carousel: car.n });
    if (next && next.status === "AGUARDANDO") afterCarousel(next);
  };
  const finish = async () => { const next = await run("end", { action: "finalizar" }); if (next) window.scrollTo({ top: 0 }); };

  if (data.expired && data.status === "AGUARDANDO") return <Unavailable title="O prazo deste link terminou" text="Peça um novo link à Forte Company para revisar os slides." />;
  if (!car || !slide) return <Unavailable />;

  const word = many ? "carrosséis" : "carrossel";
  const header = (
    <header className="sticky top-0 z-30 border-b border-zinc-100 bg-white">
      <div className="mx-auto flex h-[70px] max-w-6xl items-center justify-between gap-3 px-4 sm:h-[84px] sm:px-6">
        <Brand className="h-14 -ml-2 sm:h-[68px]" />
        <div className="min-w-0 text-right">
          <p className="truncate text-[13px] font-semibold text-zinc-900 sm:text-[15px]">{data.title}</p>
          <p className="text-[12px] text-zinc-500" data-testid="apv-progress">{screen === "done" ? "Respondido" : data.again ? `${checked} de ${changedList.length} ${changedList.length === 1 ? "ajuste conferido" : "ajustes conferidos"}` : `${replied} de ${total} slides respondidos`}</p>
        </div>
      </div>
      <div className="h-[3px] w-full bg-zinc-100"><div className="h-full bg-brand transition-[width] duration-700 ease-out" style={{ width: `${screen === "done" ? 100 : data.again ? (checked / changedList.length) * 100 : (replied / total) * 100}%` }} /></div>
    </header>
  );
  const shell = (children: React.ReactNode, test: string) => (
    <div className="min-h-dvh overflow-x-clip bg-white text-zinc-900 [color-scheme:light]" data-testid={test}>
      {staff && <p className="bg-zinc-900 px-4 py-1.5 text-center text-[12px] text-white/85" data-testid="apv-staff">Você está logado no Forte CRM. O que for marcado aqui vale como resposta do cliente.</p>}
      {header}
      {children}
      {zoom && (
        <button type="button" onClick={() => setZoom(false)} aria-label="Fechar imagem ampliada" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" data-testid="apv-zoom">
          <Media kind={slide.kind} src={old && slide.before ? slide.before : slide.src} alt="" className="apv-pop max-h-full max-w-full rounded-lg object-contain" />
          <X className="absolute right-4 top-4 h-7 w-7 text-white" />
        </button>
      )}
      {gallery && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-white" role="dialog" aria-modal="true" aria-label="Todos os slides juntos" data-testid="apv-gallery">
          <div className="sticky top-0 z-10 border-b border-zinc-100 bg-white">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div><h2 className="text-[18px] font-semibold tracking-tight">Todos os slides juntos</h2><p className="text-[12.5px] text-zinc-500">Os ajustados têm o selo vermelho. Toque em um slide para abrir.</p></div>
              <button type="button" onClick={() => setGallery(false)} className={cn(light, "!h-11 border-zinc-300 text-zinc-700 hover:border-zinc-900")} data-testid="apv-gallery-close"><X className="h-4 w-4" />Fechar</button>
            </div>
          </div>
          <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
            {full.map((c) => (
              <section key={c.n} className="mt-6">
                <h3 className="text-[15px] font-semibold">{many ? `Carrossel ${c.n}` : "Carrossel"}{c.title ? ` · ${c.title}` : ""}</h3>
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {c.slides.map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => openSlide(s.id)} className={cn("apv-in relative block w-full overflow-hidden rounded-2xl bg-zinc-100 transition hover:-translate-y-0.5", s.changed ? "ring-[2.5px] ring-brand ring-offset-2" : "ring-1 ring-black/10 hover:ring-2 hover:ring-zinc-900")} style={{ aspectRatio: ratio(s) }} aria-label={`Abrir ${slideLabel(s, many)}`} data-testid="apv-gallery-slide" data-changed={s.changed}>
                        <Media kind={s.kind} src={s.src} alt="" loading="lazy" className="h-full w-full object-cover" />
                        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11.5px] font-semibold text-white">{s.position}</span>
                        {s.changed && <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11.5px] font-bold text-white shadow-lg"><Sparkles className="h-3 w-3" />{s.adjusted ? "Ajustado" : "Rever"}</span>}
                        <Mark s={s} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  /* ───────── boas-vindas ───────── */
  if (screen === "welcome") {
    const fan = data.slides.slice(0, 3);
    return shell(
      <main className="mx-auto flex max-w-xl flex-col items-center px-5 pb-16 pt-8 text-center">
        <div className="relative h-[230px] w-full sm:h-[270px]" aria-hidden>
          {fan.map((s, i) => {
            const k = i - (fan.length - 1) / 2;
            return (
              <div key={s.id} className="apv-in absolute left-1/2 top-3 h-[200px] sm:h-[240px]" style={{ zIndex: 10 - Math.abs(Math.round(k * 2)), aspectRatio: ratio(s), animationDelay: `${i * 90}ms` }}>
                <div className="h-full w-full overflow-hidden rounded-2xl bg-zinc-100 shadow-[0_26px_50px_-22px_rgba(0,0,0,.45)] ring-1 ring-black/5" style={{ transform: `translateX(calc(-50% + ${k * 96}px)) rotate(${k * 7}deg) translateY(${Math.abs(k) * 14}px)` }}>
                  <Media kind={s.kind} src={s.src} alt="" className="h-full w-full object-cover" />
                </div>
              </div>
            );
          })}
        </div>
        <p className="apv-in mt-5 inline-flex items-center gap-2 rounded-full bg-brand/10 px-3.5 py-1.5 text-[12.5px] font-semibold text-brand" style={{ animationDelay: "220ms" }}>
          {data.round > 1 ? "Versão corrigida para revisar" : (data.slides.some((x) => x.kind === "VIDEO") ? `${total} ${total === 1 ? "item" : "itens"} para revisar` : `${carousels.length} ${carousels.length === 1 ? "carrossel" : "carrosséis"} · ${total} slides`)}
        </p>
        <h1 className="apv-in mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-[36px]" style={{ animationDelay: "280ms" }}>Olá, {data.clientName}!<br />Vamos aprovar o seu {word === "carrossel" ? "carrossel" : "conteúdo"}?</h1>
        {data.message && <p className="apv-in mt-4 w-full whitespace-pre-line rounded-2xl border border-dashed border-brand/40 bg-brand/[.04] p-4 text-left text-[14.5px] leading-relaxed text-zinc-700" style={{ animationDelay: "330ms" }} data-testid="apv-message">{data.message}</p>}
        <ol className="apv-in mt-5 w-full space-y-2.5 text-left text-[14.5px] text-zinc-700" style={{ animationDelay: "380ms" }}>
          {["Passe os slides para o lado e veja todos.", "Não gostou de algum? Toque em “Não gostei” e conte o motivo.", "Aprove cada carrossel e finalize no final."].map((t, i) => (
            <li key={t} className="flex items-start gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[12px] font-semibold text-white">{i + 1}</span>{t}</li>
          ))}
        </ol>
        <button type="button" onClick={() => { setScreen("review"); window.scrollTo({ top: 0 }); }} className={cn(solid, "apv-in mt-7")} style={{ animationDelay: "440ms" }} data-testid="apv-start">Começar a revisão<ArrowRight className="h-5 w-5" /></button>
      </main>, "apv-welcome");
  }

  /* ───────── enviado ───────── */
  if (screen === "done") {
    const changes = changesOf(data.slides), ok = data.status === "APROVADO";
    return shell(
      <main className="relative mx-auto flex max-w-2xl flex-col items-center px-5 pb-20 pt-10 text-center">
        {ok && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0">{Array.from({ length: 26 }, (_, i) => <span key={i} className="apv-fall absolute top-0 h-3 w-1.5 rounded-sm" style={{ left: `${(i * 37) % 100}%`, background: ["#D91E3A", "#111114", "#D4A017", "#F07C92"][i % 4], animationDelay: `${(i % 9) * 110}ms` }} />)}</div>}
        <span className={cn("apv-pop flex h-28 w-28 items-center justify-center rounded-full", ok ? "bg-emerald-500" : "bg-brand")} style={{ boxShadow: `0 24px 50px -18px ${ok ? "rgba(16,185,129,.9)" : "rgba(217,30,58,.85)"}` }}>
          <svg viewBox="0 0 52 52" className="h-16 w-16" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path className="apv-draw" pathLength={100} d="M13 27l9 9 18-19" /></svg>
        </span>
        <h1 className="apv-in mt-7 text-[30px] font-semibold tracking-tight sm:text-[40px]" style={{ animationDelay: "250ms" }} data-testid="apv-done-title">{ok ? (many ? "Carrosséis aprovados!" : "Carrossel aprovado!") : "Resposta enviada!"}</h1>
        <p className="apv-in mt-3 max-w-md text-[16px] leading-relaxed text-zinc-600" style={{ animationDelay: "320ms" }} data-testid="apv-done-text">
          {ok ? `${many ? "Eles vão ser enviados já prontos" : "Ele vai ser enviado já pronto"} no seu WhatsApp.` : "As alterações que você pediu a gente vai resolver aqui e envia uma mensagem para você no WhatsApp."}
        </p>
        {!ok && changes.length > 0 && (
          <section className="apv-in mt-9 w-full text-left" style={{ animationDelay: "420ms" }}>
            <h2 className="text-[13px] font-semibold uppercase tracking-[.14em] text-brand">{changes.length === 1 ? "A alteração que você pediu" : "As alterações que você pediu"}</h2>
            <ul className="mt-3 space-y-3">
              {changes.map((s) => (
                <li key={s.id} className="flex items-start gap-4 rounded-2xl border border-zinc-200 p-3" data-testid="apv-done-change">
                  <Media kind={s.kind} src={s.src} alt="" className="w-16 shrink-0 rounded-lg bg-zinc-100 object-cover" style={{ aspectRatio: ratio(s) }} />
                  <div className="min-w-0"><p className="text-[13.5px] font-semibold">{slideLabel(s, many)}</p><p className="mt-1 whitespace-pre-line break-words text-[14px] leading-relaxed text-zinc-600">{s.comment}</p></div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-10 text-[12.5px] text-zinc-400">Forte Company · Marketing e Vendas</p>
      </main>, "apv-done");
  }

  /* ───────── conferir e finalizar ───────── */
  if (screen === "summary") {
    const changes = changesOf(data.slides), missing = total - replied;
    return shell(
      <main className="mx-auto max-w-3xl px-4 pb-40 pt-7 sm:px-6">
        <h1 className="apv-in text-[27px] font-semibold tracking-tight sm:text-[34px]">Confira antes de enviar</h1>
        <p className="apv-in mt-1.5 text-[15px] text-zinc-500" style={{ animationDelay: "60ms" }}>{missing ? `Falta responder ${missing} ${missing === 1 ? "slide" : "slides"}.` : changes.length ? `${total - changes.length} aprovados e ${changes.length} com ajuste. Toque em um slide para mudar a resposta.` : "Tudo aprovado. Toque em um slide se quiser mudar a resposta."}</p>
        {full.map((c, ci) => (
          <section key={c.n} className="apv-in mt-6 rounded-3xl border border-zinc-200 p-4 sm:p-5" style={{ animationDelay: `${110 + ci * 70}ms` }}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="min-w-0 truncate text-[16px] font-semibold">{many ? `Carrossel ${c.n}` : "Carrossel"}{c.title ? ` · ${c.title}` : ""}</h2>
              <span className={cn("shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold", !answered(c) ? "bg-amber-100 text-amber-800" : changesOf(c.slides).length ? "bg-brand/10 text-brand" : "bg-emerald-100 text-emerald-700")}>{!answered(c) ? "Falta responder" : changesOf(c.slides).length ? `${changesOf(c.slides).length} ajuste${changesOf(c.slides).length > 1 ? "s" : ""}` : "Aprovado"}</span>
            </div>
            <ul className="apv-scroll mt-3 flex gap-2.5 overflow-x-auto pb-1">
              {c.slides.map((s) => (
                <li key={s.id} className="shrink-0">
                  <button type="button" onClick={() => openSlide(s.id)} className="relative block w-[78px] overflow-hidden rounded-xl bg-zinc-100 ring-1 ring-black/10 transition hover:ring-2 hover:ring-brand sm:w-[92px]" style={{ aspectRatio: ratio(s) }} aria-label={`Rever ${slideLabel(s, many)}`} data-testid="apv-sum-slide">
                    <Media kind={s.kind} src={s.src} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {s.adjusted && <span className="absolute inset-x-0 top-0 bg-brand py-0.5 text-[10px] font-bold text-white">Ajustado</span>}
                    <Mark s={s} />
                  </button>
                </li>
              ))}
            </ul>
            {changesOf(c.slides).map((s) => <p key={s.id} className="mt-2.5 rounded-xl bg-brand/[.06] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-zinc-700"><b className="text-brand">Slide {s.position}:</b> <span className="whitespace-pre-line break-words">{s.comment}</span></p>)}
          </section>
        ))}
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_40px_-24px_rgba(0,0,0,.35)]">
          <div className="mx-auto max-w-3xl">
            {error && <Problem error={error} />}
            <div className="flex gap-2.5">
              <button type="button" onClick={() => { const i = carousels.findIndex((c) => !answered(c)); go(Math.max(0, i), 0, -1); setScreen("review"); }} className={cn(light, "!h-14 border-zinc-300 text-zinc-700 hover:border-zinc-900")} data-testid="apv-back"><ArrowLeft className="h-4 w-4" /><span className="hidden sm:inline">Voltar aos slides</span><span className="sm:hidden">Voltar</span></button>
              <button type="button" onClick={() => void finish()} disabled={!!missing || !!busy} className={solid} data-testid="apv-finish">{busy === "end" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Finalizar aprovação</button>
            </div>
          </div>
        </div>
      </main>, "apv-summary");
  }

  /* ───────── revisão ───────── */
  const change = changesOf(car.slides).length, done = answered(car), isWriting = writing === slide.id, text = drafts[slide.id] ?? "";
  const nextOpen = carousels.some((c, i) => i !== pos.c && !answered(c));
  return shell(
    <main className={cn("mx-auto max-w-6xl px-0 sm:px-6 lg:pb-12", isWriting ? "pb-[420px]" : "pb-[250px]", data.again ? (many ? "[--apv-off:430px] lg:[--apv-off:408px]" : "[--apv-off:376px] lg:[--apv-off:353px]") : many ? "[--apv-off:352px] lg:[--apv-off:330px]" : "[--apv-off:298px] lg:[--apv-off:275px]")}>
      {data.again && (
        <div className="apv-in mx-4 mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl border border-brand/25 bg-brand/[.05] px-3.5 py-2.5 sm:mx-0" data-testid="apv-again" data-focus={focus}>
          <p className="min-w-0 text-[13px] leading-snug text-zinc-600">
            <b className="flex items-center gap-1.5 text-[14px] text-brand"><Sparkles className="h-4 w-4" />Fizemos os seus ajustes</b>
            {focus ? `Mostrando só ${changedList.length === 1 ? "o slide que voltou para você" : `os ${changedList.length} slides que voltaram para você`}.` : "Mostrando o carrossel inteiro."}
          </p>
          <div className="flex gap-2">
            {!focus && <button type="button" onClick={() => openSlide(changedList.find((x) => x.decision === "PENDENTE")?.id ?? changedList[0].id, false)} className={cn(light, "!h-10 !text-[13px] border-brand/40 text-brand")} data-testid="apv-only-changed">Só os ajustados</button>}
            <button type="button" onClick={() => setGallery(true)} className={cn(light, "!h-10 !text-[13px] border-zinc-300 text-zinc-800 hover:border-zinc-900")} data-testid="apv-see-all"><LayoutGrid className="h-4 w-4" />Ver todos os slides juntos</button>
          </div>
        </div>
      )}
      {many && (
        <nav aria-label="Carrosséis" className="apv-scroll flex gap-2 overflow-x-auto px-4 pt-3.5 sm:px-0">
          {carousels.map((c, i) => {
            const state = !answered(c) ? "open" : changesOf(c.slides).length ? "change" : "ok";
            return (
              <button key={c.n} type="button" onClick={() => go(i, 0, i > pos.c ? 1 : -1)} aria-current={i === pos.c} data-testid="apv-tab" data-state={state}
                className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full border pl-1.5 pr-4 text-[13.5px] font-semibold transition", i === pos.c ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 text-zinc-600 hover:border-zinc-900")}>
                <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-[12px]", state === "ok" ? "bg-emerald-500 text-white" : state === "change" ? "bg-brand text-white" : i === pos.c ? "bg-white/15" : "bg-zinc-100")}>{state === "ok" ? <Check className="h-4 w-4" /> : state === "change" ? <PencilLine className="h-3.5 w-3.5" /> : c.n}</span>
                <span className="max-w-[170px] truncate">{c.title || `Carrossel ${c.n}`}</span>
              </button>
            );
          })}
        </nav>
      )}
      <div className="mt-4 grid gap-x-8 lg:mt-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* o slide */}
        <section className="min-w-0">
          <div className="relative flex select-none items-center justify-center px-4 sm:px-14" style={{ touchAction: "pan-y" }}
            onPointerDown={(e) => { swipe.current = (e.target as HTMLElement).tagName === "VIDEO" ? null : e.clientX; }} onPointerCancel={() => { swipe.current = null; }}
            onPointerUp={(e) => { if (swipe.current === null) return; const d = e.clientX - swipe.current; swipe.current = null; if (Math.abs(d) > 45) step(d < 0 ? 1 : -1); else if (slide.kind !== "VIDEO" && (e.target as HTMLElement).closest("[data-slide]")) setZoom(true); }}>
            <figure key={slide.id} data-slide data-testid="apv-slide" data-decision={slide.decision} data-kind={slide.kind} className={cn("relative overflow-hidden rounded-[22px] bg-zinc-100 shadow-[0_34px_70px_-34px_rgba(0,0,0,.5)] ring-1 ring-black/5", pos.dir >= 0 ? "apv-next" : "apv-prev", slide.kind !== "VIDEO" && "cursor-zoom-in")}
              style={{ aspectRatio: ratio(slide), width: `min(100%, calc((100dvh - var(--apv-off)) * ${ratio(slide)}), 640px)`, minWidth: "min(100%, 240px)" }}>
              <Media key={old ? "antes" : "agora"} kind={slide.kind} src={old && slide.before ? slide.before : slide.src} play alt={`${slideLabel(slide, many)}${car.title ? ` de ${car.title}` : ""}${old ? " (versão anterior)" : ""}`} draggable={false} className={cn("h-full w-full object-contain", old && "apv-in")} />
              <figcaption className="absolute left-3 top-3 rounded-full bg-black/75 px-3 py-1 text-[12.5px] font-semibold tabular-nums text-white" data-testid="apv-counter">{slide.position} / {sizeOf(car.n)}</figcaption>
              {slide.kind !== "VIDEO" && <span className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white"><Maximize2 className="h-4 w-4" /></span>}
              {(old || (slide.changed && slide.decision === "PENDENTE")) && (
                <span className={cn("apv-pop absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3.5 text-[13px] font-bold text-white shadow-lg", old ? "bg-black/80" : "bg-brand")} data-testid="apv-version">
                  {old ? <History className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{old ? "Como estava" : slide.adjusted ? "Ajustado" : "Rever"}
                </span>
              )}
              {!old && slide.decision !== "PENDENTE" && (
                <span key={slide.decision} className={cn("apv-pop absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3.5 text-[13px] font-bold text-white shadow-lg", slide.decision === "APROVADO" ? "bg-emerald-500" : "bg-brand")} data-testid="apv-stamp">
                  {slide.decision === "APROVADO" ? <Check className="h-4 w-4" strokeWidth={3} /> : <PencilLine className="h-4 w-4" />}{slide.decision === "APROVADO" ? "Aprovado" : "Ajuste pedido"}
                </span>
              )}
            </figure>
            <button type="button" onClick={() => step(-1)} onPointerUp={(e) => e.stopPropagation()} disabled={pos.s === 0} aria-label="Slide anterior" data-testid="apv-prev" className="absolute left-1.5 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-zinc-900 shadow-[0_10px_30px_-8px_rgba(0,0,0,.45)] ring-1 ring-black/10 transition hover:scale-110 disabled:pointer-events-none disabled:opacity-0 sm:left-0"><ChevronLeft className="h-6 w-6" /></button>
            <button type="button" onClick={() => step(1)} onPointerUp={(e) => e.stopPropagation()} disabled={pos.s === car.slides.length - 1} aria-label="Próximo slide" data-testid="apv-next" className={cn("absolute right-1.5 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-white shadow-[0_12px_30px_-8px_rgba(217,30,58,.85)] transition hover:scale-110 disabled:pointer-events-none disabled:opacity-0 sm:right-0")}><ChevronRight className="h-6 w-6" /></button>
          </div>
          <ul className="apv-scroll mt-4 flex gap-2 overflow-x-auto px-4 py-1 [justify-content:safe_center] sm:px-0">
            {car.slides.map((s, i) => (
              <li key={s.id} className="shrink-0">
                <button id={`thumb-${s.id}`} type="button" onClick={() => go(pos.c, i, i > pos.s ? 1 : -1)} aria-label={`Ir para o slide ${s.position}`} aria-current={i === pos.s} data-testid="apv-thumb" data-seen={seen.has(s.id)}
                  className={cn("relative block h-16 overflow-hidden rounded-lg bg-zinc-100 transition", i === pos.s ? "ring-[2.5px] ring-brand ring-offset-2" : "ring-1 ring-black/10", !seen.has(s.id) && i !== pos.s && "opacity-45")} style={{ aspectRatio: ratio(s) }}>
                  <Media kind={s.kind} src={s.src} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
                  <Mark s={s} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* a resposta */}
        <aside className="min-w-0">
          <div className="mt-4 px-4 sm:px-0 lg:sticky lg:top-[108px] lg:mt-0">
            <p className="text-[12px] font-semibold uppercase tracking-[.16em] text-brand">{many ? `Carrossel ${car.n} de ${full.length}` : "Seu carrossel"}</p>
            <h1 className="mt-1 text-[21px] font-semibold leading-tight tracking-tight sm:text-[24px]">{car.title || `Slide ${slide.position} de ${sizeOf(car.n)}`}</h1>
            {car.caption && <Caption text={car.caption} />}
            {slide.previousComment && (
              <p className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-[13.5px] leading-relaxed text-amber-900" data-testid="apv-before"><b>Você pediu na versão anterior:</b> <span className="whitespace-pre-line break-words">{slide.previousComment}</span></p>
            )}
            {slide.before && (
              <button type="button" onClick={() => setOld(!old)} aria-pressed={old} className={cn(light, "mt-2.5 !h-11 w-full !text-[13.5px]", old ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700 hover:border-zinc-900")} data-testid="apv-compare">
                <History className="h-4 w-4" />{old ? "Voltar para a versão nova" : "Ver como estava antes"}
              </button>
            )}

            <div className="fixed inset-x-0 bottom-0 z-20 max-h-[78dvh] overflow-y-auto border-t border-zinc-200 bg-white px-4 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-18px_40px_-26px_rgba(0,0,0,.4)] lg:static lg:max-h-none lg:overflow-visible lg:border-0 lg:p-0 lg:shadow-none" data-testid="apv-dock">
            <div className="mx-auto max-w-xl lg:mt-4 lg:max-w-none lg:rounded-3xl lg:border lg:border-zinc-200 lg:p-4">
              <p className="hidden text-[13px] font-semibold text-zinc-500 lg:block">Slide {slide.position}: o que achou?</p>
              {slide.decision === "AJUSTE" && !isWriting && (
                <div className="apv-in mb-2.5 rounded-2xl bg-brand/[.06] px-3.5 py-2.5 lg:mb-0 lg:mt-2.5 lg:p-3.5" data-testid="apv-saved-change">
                  <p className="text-[13px] font-semibold text-brand">Seu pedido de ajuste</p>
                  <p className="mt-1 whitespace-pre-line break-words text-[14px] leading-relaxed text-zinc-700 max-lg:line-clamp-2">{slide.comment}</p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5 lg:mt-2.5">
                <button type="button" onClick={openChange} disabled={!!busy} aria-expanded={isWriting} className={cn(light, slide.decision === "AJUSTE" || isWriting ? "border-brand bg-brand/[.06] text-brand" : "border-zinc-300 text-zinc-700 hover:border-brand hover:text-brand")} data-testid="apv-dislike">
                  {slide.decision === "AJUSTE" ? <PencilLine className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />}{slide.decision === "AJUSTE" ? "Editar ajuste" : "Não gostei"}
                </button>
                <button type="button" onClick={() => void approveSlide()} disabled={!!busy} className={cn(light, slide.decision === "APROVADO" ? "border-emerald-500 bg-emerald-500 text-white" : "border-zinc-300 text-zinc-700 hover:border-emerald-500 hover:text-emerald-600")} data-testid="apv-like">
                  {busy === "ok" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}{slide.decision === "APROVADO" ? "Aprovado" : slide.decision === "AJUSTE" ? "Gostei assim" : "Aprovar slide"}
                </button>
              </div>
              {/* o campo desce quando a pessoa não gostou: o motivo é obrigatório */}
              <div className={cn("grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(.22,.85,.22,1)]", isWriting ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} aria-hidden={!isWriting}>
                <div className="min-h-0 overflow-hidden">
                  <div key={shake} className={cn("px-0.5 pb-0.5 pt-3.5", shake > 0 && "apv-shake")}>
                    <label htmlFor="apv-comment" className="block text-[14.5px] font-semibold">O que você não gostou neste slide? <span className="text-brand">*</span></label>
                    <textarea id="apv-comment" ref={area} value={text} onChange={(e) => setDrafts((d) => ({ ...d, [slide.id]: e.target.value }))} maxLength={COMMENT_MAX} rows={3} tabIndex={isWriting ? 0 : -1} required
                      placeholder="Ex.: trocar a frase do título, usar outra foto, a cor não combinou…" data-testid="apv-comment"
                      className="mt-2 w-full resize-y rounded-2xl border border-zinc-300 bg-white p-3.5 text-[16px] leading-relaxed text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand focus:ring-4 focus:ring-brand/15" />
                    {shake > 0 && commentProblem(text) && <p className="mt-1 text-[13px] font-medium text-brand" role="alert" data-testid="apv-required">{commentProblem(text)}</p>}
                    <div className="mt-2.5 flex gap-2.5">
                      <button type="button" onClick={() => { setWriting(null); setError(null); }} tabIndex={isWriting ? 0 : -1} className={cn(light, "border-zinc-300 text-zinc-600 hover:border-zinc-900")} data-testid="apv-cancel">Cancelar</button>
                      <button type="button" onClick={() => void sendChange()} disabled={!!busy} tabIndex={isWriting ? 0 : -1} className={cn(solid, "!h-12 !text-[14.5px]", !!commentProblem(text) && "!bg-zinc-200 !text-zinc-500 !shadow-none")} data-testid="apv-send">
                        {busy === "change" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}Enviar ajuste
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {error && <div className="mx-auto mt-2 max-w-xl lg:max-w-none"><Problem error={error} /></div>}
            <div className={cn("mx-auto mt-2 max-w-xl lg:mt-3 lg:max-w-none lg:pt-3", isWriting && "max-lg:hidden")}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-[12.5px] text-zinc-500 lg:mb-2 lg:text-[13px]">
                <span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4" />{allSeen ? (focus ? "Você viu o que mudou" : "Você viu todos os slides") : `Você viu ${seenCount} de ${car.slides.length} ${focus ? "ajustados" : "slides"}`}</span>
                {change > 0 && <span className="font-semibold text-brand">{change} com ajuste</span>}
              </div>
              {done ? (
                <button type="button" onClick={() => { if (nextOpen) afterCarousel(data); else { setScreen("summary"); window.scrollTo({ top: 0 }); } }} className={cn(solid, "apv-in !bg-zinc-900 !shadow-none hover:!bg-black")} data-testid="apv-continue">
                  {nextOpen ? "Ir para o próximo carrossel" : "Revisar e finalizar"}<ArrowRight className="h-5 w-5" />
                </button>
              ) : (
                <button type="button" onClick={() => (allSeen ? void approveCarousel() : step(pos.s < car.slides.length - 1 ? 1 : 0))} disabled={!!busy || (!allSeen && pos.s === car.slides.length - 1)} className={cn(solid, !allSeen && "!bg-zinc-900 !shadow-none hover:!bg-black")} data-testid="apv-carousel" data-ready={allSeen}>
                  {busy === "carousel" ? <Loader2 className="h-5 w-5 animate-spin" /> : allSeen ? <CheckCheck className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
                  {!allSeen ? (focus ? "Veja os ajustados para aprovar" : "Veja todos os slides para aprovar") : change ? `Concluir carrossel com ${change} ajuste${change > 1 ? "s" : ""}` : focus ? (car.slides.length === 1 ? "Aprovar o ajuste" : "Aprovar os ajustes") : "Aprovar carrossel"}
                </button>
              )}
              {!done && allSeen && change > 0 && <p className="mt-1.5 text-center text-[12px] text-zinc-500">Os outros slides ficam aprovados.</p>}
            </div>
            </div>
          </div>
        </aside>
      </div>
    </main>, "apv-review");
}

/** bolinha de aprovado/ajuste por cima das miniaturas */
function Mark({ s }: { s: PublicSlide }) {
  if (s.decision === "PENDENTE") return null;
  return <span className={cn("apv-pop absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full text-white ring-2 ring-white", s.decision === "APROVADO" ? "bg-emerald-500" : "bg-brand")} data-mark={s.decision}>{s.decision === "APROVADO" ? <Check className="h-3 w-3" strokeWidth={4} /> : <PencilLine className="h-2.5 w-2.5" />}</span>;
}

function Caption({ text }: { text: string }) {
  const [open, setOpen] = React.useState(false);
  const long = text.length > 140 || text.includes("\n");
  return (
    <div className="mt-3 border-l-[3px] border-brand pl-3" data-testid="apv-caption">
      <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand">Legenda</p>
      <p className={cn("mt-0.5 whitespace-pre-line break-words text-[13.5px] leading-relaxed text-zinc-600", long && !open && "line-clamp-2")}>{text}</p>
      {long && <button type="button" onClick={() => setOpen(!open)} className="mt-0.5 text-[12.5px] font-semibold text-zinc-900 underline underline-offset-2">{open ? "Ver menos" : "Ver a legenda inteira"}</button>}
    </div>
  );
}

function Problem({ error }: { error: { text: string; reload?: boolean } }) {
  return (
    <div className="apv-in mb-2.5 flex items-start gap-2.5 rounded-2xl border border-brand/30 bg-brand/[.06] p-3 text-[13.5px] text-zinc-800" role="alert" data-testid="apv-error">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
      <span className="flex-1">{error.text}</span>
      {error.reload && <button type="button" onClick={() => window.location.reload()} className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand"><RefreshCw className="h-3.5 w-3.5" />Atualizar</button>}
    </div>
  );
}

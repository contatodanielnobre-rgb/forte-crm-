"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, CheckCheck, FolderUp, ImagePlus, Loader2, PenTool, Send, Trash2, Wand2, X } from "lucide-react";
import { useToast } from "@/components/toast";
import { fmtDate } from "@/lib/format";
import { CAPTION_MAX, MAX_CAROUSELS, MAX_SLIDES } from "@/lib/approvals/shared";
import type { StudioCarousel } from "@/lib/approvals/studio";
import { cn } from "@/lib/utils";
import { createApproval } from "../api";
import { ACCEPT, ACCEPT_HINT, accepted, isVideo, uploadAll } from "../upload";
import { Media } from "@/components/approval-media";
import { PaperPicker, type PaperFile } from "./paper-picker";

interface Client { id: string; name: string; contact: string; phone: string }
interface Pick { key: string; url: string; imageId?: string; file?: File; uploaded?: { path: string; width: number; height: number }; order: number; kind: "IMAGEM" | "VIDEO" }
interface Group { key: string; title: string; caption: string; slides: Pick[] }

const fromStudio = (c: StudioCarousel): Group => ({ key: c.id, title: c.title, caption: c.caption, slides: c.slides.map((s) => ({ key: s.imageId, url: s.url, imageId: s.imageId, order: s.index, kind: "IMAGEM" as const })) });
const natural = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });

export function Builder({ clients, carousels, preselect, client, canCreator, paper }: { clients: Client[]; carousels: StudioCarousel[]; preselect: string | null; client: string | null; canCreator: boolean; paper: { connected: boolean; canSettings: boolean } }) {
  const router = useRouter();
  const { push } = useToast();
  const wanted = carousels.find((c) => c.id === preselect);
  const [groups, setGroups] = React.useState<Group[]>(() => (wanted ? [fromStudio(wanted)] : []));
  const [tab, setTab] = React.useState<"criador" | "computador" | "paper">(carousels.length ? "criador" : "computador");
  const start = clients.find((c) => c.id === client);
  const [clientId, setClientId] = React.useState(start?.id ?? "");
  const [clientName, setClientName] = React.useState(start?.name ?? "");
  const [phone, setPhone] = React.useState(start?.phone ?? "");
  const [title, setTitle] = React.useState(wanted?.title ?? "");
  const touched = React.useRef(false);
  const [message, setMessage] = React.useState("");
  const [days, setDays] = React.useState(30);
  const [sending, setSending] = React.useState<null | string>(null);
  const [over, setOver] = React.useState(false);
  const urls = React.useRef<string[]>([]);
  React.useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);

  const total = groups.reduce((n, g) => n + g.slides.length, 0);
  // o título acompanha o primeiro carrossel até a pessoa escrever o dela
  React.useEffect(() => { if (!touched.current) setTitle(groups[0]?.title ?? ""); }, [groups]);

  const chooseClient = (id: string) => {
    setClientId(id);
    const c = clients.find((x) => x.id === id);
    if (c) { setClientName(c.name); setPhone(c.phone); }
  };
  const toggleSlide = (c: StudioCarousel, imageId: string) => setGroups((list) => {
    const g = list.find((x) => x.key === c.id);
    const full = fromStudio(c);
    if (!g) return [...list, { ...full, slides: full.slides.filter((s) => s.imageId === imageId) }];
    const has = g.slides.some((s) => s.imageId === imageId);
    const slides = has ? g.slides.filter((s) => s.imageId !== imageId) : [...g.slides, full.slides.find((s) => s.imageId === imageId)!].sort((a, b) => a.order - b.order);
    return slides.length ? list.map((x) => (x.key === c.id ? { ...x, slides } : x)) : list.filter((x) => x.key !== c.id);
  });
  const toggleAll = (c: StudioCarousel) => setGroups((list) => {
    const g = list.find((x) => x.key === c.id);
    if (g && g.slides.length === c.slides.length) return list.filter((x) => x.key !== c.id);
    return g ? list.map((x) => (x.key === c.id ? { ...x, slides: fromStudio(c).slides } : x)) : [...list, fromStudio(c)];
  });

  /** cada seleção de imagens vira um carrossel (numa pasta, cada subpasta vira um); cada vídeo vira um item próprio */
  const addFiles = (files: File[]) => {
    const good = files.filter(accepted);
    if (good.length < files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/")).length) push(`Alguns arquivos ficaram de fora. ${ACCEPT_HINT}`, "error");
    if (!good.length) return;
    const pick = (file: File, i: number): Pick => { const url = URL.createObjectURL(file); urls.current.push(url); return { key: crypto.randomUUID(), url, file, order: i, kind: isVideo(file) ? "VIDEO" : "IMAGEM" }; };
    const videos: Group[] = good.filter(isVideo).sort((a, b) => natural(a.name, b.name))
      .map((f) => ({ key: crypto.randomUUID(), title: f.name.replace(/\.[^.]+$/, ""), caption: "", slides: [pick(f, 0)] }));
    const byFolder = new Map<string, File[]>();
    for (const f of good.filter((x) => !isVideo(x))) {
      const parts = (f.webkitRelativePath || "").split("/");
      const folder = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
      byFolder.set(folder, [...(byFolder.get(folder) ?? []), f]);
    }
    const made: Group[] = [...byFolder.entries()].sort((a, b) => natural(a[0], b[0])).map(([folder, list]) => ({
      key: crypto.randomUUID(), title: folder.split("/").pop() || "", caption: "",
      slides: list.sort((a, b) => natural(a.name, b.name)).map(pick),
    }));
    setGroups((g) => [...g, ...made, ...videos]);
  };

  /** artes importadas do Paper (já estão no armazenamento) viram um carrossel novo */
  const addPaper = (files: PaperFile[], name: string) => setGroups((g) => [...g, { key: crypto.randomUUID(), title: name, caption: "", slides: files.map((f, i) => ({ key: crypto.randomUUID(), url: f.url, uploaded: { path: f.path, width: f.width, height: f.height }, order: i, kind: "IMAGEM" as const })) }]);

  const edit = (key: string, over: Partial<Group>) => setGroups((list) => list.map((g) => (g.key === key ? { ...g, ...over } : g)));
  const move = (i: number, d: number) => setGroups((list) => { const j = i + d; if (j < 0 || j >= list.length) return list; const a = [...list]; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const shift = (key: string, i: number, d: number) => setGroups((list) => list.map((g) => { if (g.key !== key) return g; const j = i + d; if (j < 0 || j >= g.slides.length) return g; const a = [...g.slides]; [a[i], a[j]] = [a[j], a[i]]; return { ...g, slides: a }; }));
  const drop = (key: string, slide: string) => setGroups((list) => list.map((g) => (g.key === key ? { ...g, slides: g.slides.filter((s) => s.key !== slide) } : g)).filter((g) => g.slides.length));

  const problem = !total ? "Escolha pelo menos uma arte ou vídeo." : groups.length > MAX_CAROUSELS ? `No máximo ${MAX_CAROUSELS} carrosséis por link.` : total > MAX_SLIDES ? `No máximo ${MAX_SLIDES} slides por link.` : clientName.trim().length < 2 ? "Informe o nome do cliente." : title.trim().length < 2 ? "Dê um título ao envio." : "";

  const submit = async () => {
    if (problem || sending) { if (problem) push(problem, "error"); return; }
    try {
      const files = groups.flatMap((g) => g.slides.filter((s) => s.file).map((s) => s.file!));
      setSending(files.length ? `Enviando arquivos 0 de ${files.length}…` : "Gerando o link…");
      const sent = files.length ? await uploadAll(files, (n) => setSending(`Enviando arquivos ${n} de ${files.length}…`)) : [];
      const bySlide = new Map(groups.flatMap((g) => g.slides.filter((s) => s.file)).map((s, i) => [s.key, sent[i]]));
      setSending("Gerando o link…");
      const r = await createApproval({
        clientId: clientId || null, clientName, clientPhone: phone || null, title, message: message || null, days,
        carousels: groups.map((g) => ({ title: g.title || null, caption: g.caption || null, slides: g.slides.map((s) => (s.imageId ? { from: "criador" as const, imageId: s.imageId } : { from: "envio" as const, ...(s.uploaded ?? bySlide.get(s.key)!) })) })),
      });
      if (!r.ok) throw new Error(r.error);
      router.push(`/aprovacoes/${r.id}?novo=1`);
    } catch (e) { push(e instanceof Error ? e.message : "Não consegui gerar o link.", "error"); setSending(null); }
  };

  return (
    <div className="grid gap-4 pb-28 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">1. Escolha as artes ou vídeos</h2>
            <div className="flex rounded-xl bg-surface-2 p-1 text-sm">
              {([["criador", "Do Criador", Wand2], ["paper", "Do Paper", PenTool], ["computador", "Do computador", ImagePlus]] as const).map(([k, label, Icon]) => (
                <button key={k} type="button" onClick={() => setTab(k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition", tab === k ? "bg-surface font-medium shadow-sm" : "text-muted")} data-testid={`source-${k}`}><Icon size={14} />{label}</button>
              ))}
            </div>
          </div>

          {tab === "paper" ? (
            <PaperPicker connected={paper.connected} canSettings={paper.canSettings} onImport={addPaper} />
          ) : tab === "computador" ? (
            <div className={cn("mt-4 rounded-2xl border-2 border-dashed p-8 text-center transition", over ? "border-brand bg-brand/5" : "border-line")}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}>
              <ImagePlus className="mx-auto text-brand" size={30} />
              <p className="mt-2 font-medium">Arraste aqui as artes de um carrossel ou os vídeos</p>
              <p className="mt-1 text-sm text-muted">As artes entram na ordem do nome do arquivo (01, 02, 03…) e cada envio vira um carrossel. Cada vídeo (MP4, MOV ou WEBM, até 100 MB) vira um item próprio.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <label className="btn-primary btn-sm cursor-pointer"><ImagePlus size={14} />Escolher artes ou vídeos<input type="file" accept={ACCEPT} multiple className="hidden" data-testid="files" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} /></label>
                <label className="btn-secondary btn-sm cursor-pointer"><FolderUp size={14} />Pasta com vários carrosséis<input type="file" multiple className="hidden" data-testid="folder" {...({ webkitdirectory: "" } as object)} onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} /></label>
              </div>
            </div>
          ) : !carousels.length ? (
            <p className="mt-4 rounded-2xl bg-surface-2 p-6 text-center text-sm text-muted">Ainda não há carrosséis prontos no Criador. {canCreator && <Link href="/criador" className="text-brand font-medium">Criar um agora</Link>}</p>
          ) : (
            <ul className="mt-4 space-y-4">
              {carousels.map((c) => {
                const g = groups.find((x) => x.key === c.id), n = g?.slides.length ?? 0, full = n === c.slides.length;
                return (
                  <li key={c.id} className={cn("rounded-2xl border p-3 transition", n ? "border-brand/60 bg-brand/[.03]" : "border-line")} data-testid="studio-carousel">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{c.title}</p><p className="text-xs text-muted">{c.brand} · {fmtDate(c.createdAt)} · {c.slides.length} {c.slides.length === 1 ? "slide" : "slides"}</p></div>
                      <button type="button" onClick={() => toggleAll(c)} className={cn("btn-sm shrink-0", full ? "btn-primary" : "btn-secondary")} data-testid="studio-all">{full ? <Check size={14} /> : <CheckCheck size={14} />}{full ? "Todos marcados" : "Marcar todos"}</button>
                    </div>
                    <ul className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
                      {c.slides.map((s) => {
                        const on = !!g?.slides.some((x) => x.imageId === s.imageId);
                        return (
                          <li key={s.imageId} className="shrink-0">
                            <button type="button" onClick={() => toggleSlide(c, s.imageId)} aria-pressed={on} aria-label={`Slide ${s.index}`} className={cn("relative block h-32 overflow-hidden rounded-xl bg-surface-2 transition", on ? "ring-[3px] ring-brand" : "ring-1 ring-line hover:ring-brand/50")} style={{ aspectRatio: s.width && s.height ? s.width / s.height : 0.8 }} data-testid="studio-slide">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={s.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                              <span className={cn("absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white", on ? "bg-brand text-white" : "bg-black/35 text-transparent")}><Check size={13} strokeWidth={3} /></span>
                              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 text-[10px] font-medium text-white">{s.index}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {!!groups.length && (
          <section className="card p-4">
            <h2 className="font-semibold">Neste link, nesta ordem</h2>
            <ul className="mt-3 space-y-3">
              {groups.map((g, gi) => (
                <li key={g.key} className="rounded-2xl border border-line p-3" data-testid="group">
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-sm font-semibold text-white">{gi + 1}</span>
                    <input value={g.title} onChange={(e) => edit(g.key, { title: e.target.value })} maxLength={140} placeholder={g.slides[0]?.kind === "VIDEO" ? "Nome do vídeo (opcional)" : "Nome do carrossel (opcional)"} className="input" data-testid="group-title" />
                    <button type="button" className="btn-ghost btn-icon shrink-0" onClick={() => move(gi, -1)} disabled={!gi} aria-label="Subir carrossel"><ArrowUp size={15} /></button>
                    <button type="button" className="btn-ghost btn-icon shrink-0" onClick={() => move(gi, 1)} disabled={gi === groups.length - 1} aria-label="Descer carrossel"><ArrowDown size={15} /></button>
                    <button type="button" className="btn-ghost btn-icon shrink-0 text-red-600" onClick={() => setGroups((l) => l.filter((x) => x.key !== g.key))} aria-label="Tirar carrossel"><Trash2 size={15} /></button>
                  </div>
                  <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
                    {g.slides.map((s, i) => (
                      <li key={s.key} className="group relative shrink-0" data-testid="group-slide">
                        <Media kind={s.kind} src={s.url} className={cn("h-24 rounded-lg bg-surface-2 object-cover ring-1 ring-line", s.kind === "VIDEO" ? "w-[54px]" : "w-auto min-w-[60px]")} />
                        <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 text-[10px] font-medium text-white">{i + 1}</span>
                        <button type="button" onClick={() => drop(g.key, s.key)} aria-label="Tirar slide" className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-black/80 text-white"><X size={12} /></button>
                        {!s.imageId && <span className="absolute inset-x-1 bottom-1 flex justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                          <button type="button" onClick={() => shift(g.key, i, -1)} disabled={!i} aria-label="Mover para antes" className="grid h-5 w-5 place-items-center rounded bg-black/70 text-white disabled:opacity-30"><ArrowLeft size={11} /></button>
                          <button type="button" onClick={() => shift(g.key, i, 1)} disabled={i === g.slides.length - 1} aria-label="Mover para depois" className="grid h-5 w-5 place-items-center rounded bg-black/70 text-white disabled:opacity-30"><ArrowRight size={11} /></button>
                        </span>}
                      </li>
                    ))}
                  </ul>
                  <textarea value={g.caption} onChange={(e) => edit(g.key, { caption: e.target.value })} maxLength={CAPTION_MAX} placeholder="Legenda do post (opcional): o cliente vê junto do material" className="input mt-2 !min-h-[60px]" data-testid="group-caption" />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <aside className="min-w-0">
        <section className="card p-4 space-y-3 lg:sticky lg:top-20">
          <h2 className="font-semibold">2. Para quem é</h2>
          <div><label className="label" htmlFor="apv-client">Cliente do CRM</label>
            <select id="apv-client" className="input" value={clientId} onChange={(e) => chooseClient(e.target.value)} data-testid="client"><option value="">Outro (digitar o nome)</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.contact !== c.name ? ` (${c.contact})` : ""}</option>)}</select></div>
          <div><label className="label" htmlFor="apv-name">Nome que aparece para o cliente</label><input id="apv-name" className="input" value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={120} placeholder="Ex.: Barbearia do João" data-testid="client-name" /></div>
          <div><label className="label" htmlFor="apv-phone">WhatsApp (opcional)</label><input id="apv-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} inputMode="tel" placeholder="(85) 90000-0000" data-testid="client-phone" /></div>
          <div><label className="label" htmlFor="apv-title">Título do envio</label><input id="apv-title" className="input" value={title} onChange={(e) => { touched.current = true; setTitle(e.target.value); }} maxLength={140} placeholder="Ex.: Carrosséis de dezembro" data-testid="title" /></div>
          <div><label className="label" htmlFor="apv-msg">Recado para o cliente (opcional)</label><textarea id="apv-msg" className="input" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} placeholder="Ex.: confira os preços antes de aprovar." data-testid="message" /></div>
          <div><label className="label" htmlFor="apv-days">O link vale por</label><select id="apv-days" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 dias</option><option value={15}>15 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option></select></div>
        </section>
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 py-3 lg:left-[260px]">
        <div className="mx-auto flex max-w-[1600px] items-center gap-3">
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold" data-testid="selected">{groups.length} {groups.length === 1 ? "post" : "posts"} · {total} {total === 1 ? "item" : "itens"}</p><p className="truncate text-xs text-muted">{sending ?? (problem || "Tudo pronto para gerar o link.")}</p></div>
          <button type="button" onClick={() => void submit()} disabled={!!problem || !!sending} className="btn-primary h-11 px-6" data-testid="generate">{sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}Gerar link</button>
        </div>
      </div>
    </div>
  );
}

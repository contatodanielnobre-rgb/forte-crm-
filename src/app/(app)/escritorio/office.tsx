"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import type { OfficeData } from "./data";

/** Escritório virtual 3D ligado ao CRM: a cena (scene.ts) é carregada só no navegador e recebe os dados reais. */
export function Office({ data }: { data: OfficeData }) {
  const root = React.useRef<HTMLDivElement>(null);
  const api = React.useRef<{ update: (d: OfficeData) => void; destroy: () => void } | null>(null);
  const router = useRouter();
  const [err, setErr] = React.useState<string | null>(null);
  const first = React.useRef(data);

  React.useEffect(() => {
    let off = false;
    import("./scene")
      .then(({ mountOffice }) => { if (!off && root.current) api.current = mountOffice(root.current, first.current); })
      .catch((e) => setErr(String(e?.message || e)));
    return () => { off = true; api.current?.destroy(); api.current = null; };
  }, []);
  React.useEffect(() => { api.current?.update(data); }, [data]);
  // dados frescos do CRM a cada minuto, sem recarregar a cena
  React.useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 30_000); return () => clearInterval(t); }, [router]);

  return (
    <div className="fo" ref={root}>
      <style>{CSS}</style>
      <div className="fo-top">
        <div><h1>Escritório virtual</h1><p className="fo-muted">O time da Forte (humanos e IA) com o trabalho registrado no CRM. O status vem das tarefas e execuções reais. Atualiza a cada 30 s.</p></div>
        <span className="fo-sp" />
        <span className="fo-stat" data-o="st" />
        <span className="fo-muted fo-upd" data-o="upd" />
      </div>
      <div className="fo-main">
        <aside>
          <div className="fo-tabs" role="tablist">
            <button role="tab" aria-selected="true" data-o="tA">Agentes</button>
            <button role="tab" aria-selected="false" data-o="tF">Atividade no CRM</button>
          </div>
          <div className="fo-filt"><label>Cliente <select data-o="fc" /></label></div>
          <div className="fo-list" data-o="list" />
          <ul className="fo-feed" data-o="feed" hidden />
        </aside>
        <section className="fo-stage" data-o="stage">
          {err && <div className="fo-load">Não foi possível montar o escritório: {err}</div>}
          <canvas data-o="c" aria-label="Escritório 3D da Forte Company" />
          <div className="fo-labels" data-o="labels" />
          <div className="fo-hint">Arraste para girar · Shift ou botão direito para mover · roda para zoom · clique num agente</div>
          <div className="fo-ctr">
            <button data-o="bZi" aria-label="Aproximar">+</button><button data-o="bUp" aria-label="Mover para cima">↑</button><button data-o="bZo" aria-label="Afastar">−</button>
            <button data-o="bL" aria-label="Mover para a esquerda">←</button><button data-o="bR0" aria-label="Recentralizar">⌂</button><button data-o="bR" aria-label="Mover para a direita">→</button>
            <button data-o="bRl" aria-label="Girar à esquerda">⟲</button><button data-o="bDn" aria-label="Mover para baixo">↓</button><button data-o="bRr" aria-label="Girar à direita">⟳</button>
          </div>
        </section>
      </div>
    </div>
  );
}

const CSS = `
.fo{--p:#111114;--l:#232329;--i:#f1f1ee;--m:#9a9aa3;--b:#D91E3A;color:var(--i);background:#0a0a0c;border:1px solid var(--l);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;height:calc(100dvh - 7.5rem);min-height:560px}
.fo *{box-sizing:border-box;min-width:0}
.fo-top{display:flex;align-items:center;gap:14px;padding:12px 16px;border-bottom:1px solid var(--l);flex-wrap:wrap}
.fo h1{margin:0;font-size:18px;font-weight:700}.fo-muted{color:var(--m);font-size:13px;margin:0}.fo-sp{flex:1}
.fo-stat{font-size:13px;color:var(--m)}.fo-stat b{color:var(--i)}
.fo-main{display:grid;grid-template-columns:330px minmax(0,1fr);flex:1;min-height:0}
.fo aside{background:var(--p);border-right:1px solid var(--l);display:flex;flex-direction:column;min-height:0}
.fo-tabs{display:flex;border-bottom:1px solid var(--l)}
.fo-tabs button{flex:1;background:none;border:0;color:var(--m);font-weight:600;font-size:14px;padding:12px;cursor:pointer;border-bottom:2px solid transparent;min-height:44px}
.fo-tabs button[aria-selected=true]{color:var(--i);border-color:var(--b)}
.fo-filt{padding:10px 12px;border-bottom:1px solid var(--l);font-size:13px;color:var(--m)}
.fo-filt label{display:flex;gap:8px;align-items:center}
.fo select{flex:1;background:#0c0c0f;color:var(--i);border:1px solid var(--l);border-radius:8px;padding:8px;font-size:16px;min-height:40px}
.fo-list{overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px;flex:1}
.fo .card{border:1px solid var(--l);border-radius:12px;padding:10px 12px;background:#0d0d10;cursor:pointer;display:grid;grid-template-columns:34px 1fr;gap:4px 10px;text-align:left;color:inherit;font:inherit;width:100%}
.fo .card:hover,.fo .card:focus-visible{border-color:#3a3a44;outline:none}
.fo .card.sel{border-color:var(--b);box-shadow:0 0 0 1px var(--b) inset}
.fo .av{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-weight:800;color:#111;grid-row:span 3}
.fo .nm{display:flex;align-items:center;gap:8px;font-weight:600;flex-wrap:wrap}
.fo .pill{font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:99px;white-space:nowrap}
.fo .p-bad{background:#3a1016;color:#ff8a9a}.fo .late{color:#ff8a9a;font-weight:600}
.fo .lnk{display:block;margin:-2px 4px 4px;font-size:13px;color:#ff8a9a;text-decoration:none;font-weight:600}.fo .lnk:hover{text-decoration:underline}
.fo .p-work{background:#0f2a22;color:#5fe0b0}.fo .p-walk{background:#2a2410;color:#f5c860}.fo .p-meet{background:#13203a;color:#8fb6ff}.fo .p-break{background:#1f1f25;color:#a8a8b3}
.fo .role{font-size:13px;color:var(--m)}
.fo .task{font-size:13px;color:#d8d8d2}.fo .task i{font-style:normal;color:var(--b)}
.fo .tag{display:inline-block;font-size:11.5px;padding:1px 7px;border-radius:6px;background:#1c1c22;color:#cfcfd6;margin-left:4px;white-space:nowrap}
.fo .q{grid-column:1/-1;margin:6px 0 0;padding:8px 0 0 16px;border-top:1px solid var(--l);font-size:12.5px;color:#cfcfd6;display:grid;gap:4px}
.fo-feed{list-style:none;margin:0;padding:10px 14px;overflow:auto;flex:1;font-size:13.5px}
.fo-feed li{padding:8px 0;border-bottom:1px solid #1a1a1f;display:grid;grid-template-columns:86px 1fr;gap:8px}
.fo-feed time{color:var(--m);font-variant-numeric:tabular-nums}
.fo-stage{position:relative;min-height:0;overflow:hidden;background:radial-gradient(ellipse at 50% 40%,#1a1a20,#08080a 70%)}
.fo-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.fo-labels{position:absolute;inset:0;pointer-events:none}
.fo .lb{position:absolute;transform:translate(-50%,-100%);background:rgba(12,12,15,.86);border:1px solid #2c2c33;border-radius:99px;padding:2px 9px 2px 7px;font-size:12px;font-weight:600;white-space:nowrap;display:flex;align-items:center;gap:6px;pointer-events:auto;cursor:pointer;color:#f1f1ee}
.fo .lb .d{width:7px;height:7px;border-radius:50%}
.fo .lb.sel{border-color:var(--b);background:rgba(60,8,18,.92)}.fo .lb.dim{opacity:.25}
.fo .bub{position:absolute;transform:translate(-50%,-100%);background:#f1f1ee;color:#111;border-radius:10px;padding:6px 10px;font-size:12.5px;max-width:240px;box-shadow:0 6px 20px #0008}
.fo .bub::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:#f1f1ee}
.fo-ctr{position:absolute;right:14px;bottom:14px;display:grid;grid-template-columns:repeat(3,44px);gap:6px}
.fo-ctr button{width:44px;height:44px;border-radius:10px;border:1px solid var(--l);background:rgba(17,17,20,.9);color:var(--i);font-weight:600;font-size:18px;cursor:pointer}
.fo-ctr button:focus-visible{outline:2px solid var(--b)}
.fo-hint{position:absolute;left:14px;bottom:14px;font-size:12.5px;color:var(--m);background:rgba(10,10,12,.75);padding:6px 10px;border-radius:8px;max-width:55%}
.fo-load{position:absolute;inset:0;display:grid;place-items:center;color:var(--m);padding:20px;text-align:center}
@media(max-width:900px){
 .fo{height:auto}
 .fo-main{display:flex;flex-direction:column-reverse}
 .fo-stage{height:60vh;min-height:380px}
 .fo aside{border-right:0;border-top:1px solid var(--l)}
 .fo-list,.fo-feed{max-height:60vh}
 .fo-hint,.fo-upd{display:none}
 .fo-ctr{grid-template-columns:repeat(5,44px);right:10px;bottom:10px}
 .fo-ctr [data-o=bUp],.fo-ctr [data-o=bDn],.fo-ctr [data-o=bL],.fo-ctr [data-o=bR]{display:none}
}`;

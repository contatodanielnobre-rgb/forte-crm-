/* Cartões da tela de Social Mídia, no mesmo desenho da tela de Aprovações: capas em leque, situação,
   barra de aprovados/ajustes e os botões Abrir e Copiar link. */
import Link from "next/link";
import { Check, Clapperboard, GalleryHorizontal, Image as ImageIcon, PencilLine } from "lucide-react";
import { Badge } from "@/components/ui";
import { Media } from "@/components/approval-media";
import { fmtRelative } from "@/lib/format";
import { publicBase } from "@/lib/approvals/shared";
import { KINDS, kindCount, type Kind } from "@/lib/social/shared";
import { OVERALL_LABEL, OVERALL_TONE, type Cover, type Overall } from "@/lib/social/list";
import { CopyLink } from "../aprovacoes/copy-link";

const KIND_ICON: Record<Kind, typeof ImageIcon> = { REELS: Clapperboard, CARROSSEL: GalleryHorizontal, POST: ImageIcon };

export function KindChips({ kinds }: { kinds: Record<Kind, number> }) {
  const list = KINDS.filter((k) => kinds[k] > 0);
  if (!list.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-x-2.5 gap-y-1">
      {list.map((k) => { const Icon = KIND_ICON[k]; return <span key={k} className="inline-flex items-center gap-1"><Icon size={12} />{kindCount(k, kinds[k])}</span>; })}
    </span>
  );
}

export function SocialCard({ href, title, meta, overall, ok, change, total, covers, urls, when, link, kinds, testid = "social-card" }: {
  href: string; title: string; meta: React.ReactNode; overall: Overall; ok: number; change: number; total: number;
  covers: Cover[]; urls: Map<string, string>; when: Date; link: string; kinds: Record<Kind, number>; testid?: string;
}) {
  return (
    <li className="card overflow-hidden animate-fadeUp flex flex-col" data-testid={testid} data-status={overall}>
      <Link href={href} className="group relative flex h-44 items-center justify-center overflow-hidden bg-[radial-gradient(120%_120%_at_100%_0%,rgba(217,30,58,.28),transparent_55%)] bg-surface-2">
        {covers.length ? covers.map((s, i) => {
          const k = i - (covers.length - 1) / 2;
          return <Media key={s.path} kind={s.video ? "VIDEO" : "IMAGEM"} src={urls.get(s.path) ?? ""} loading="lazy" className="absolute h-36 rounded-xl object-cover shadow-lg ring-1 ring-black/10 transition-transform duration-500 group-hover:scale-105" style={{ aspectRatio: s.ratio || 0.8, transform: `translateX(${k * 62}px) rotate(${k * 7}deg) translateY(${Math.abs(k) * 8}px)`, zIndex: 5 - Math.abs(Math.round(k * 2)) }} />;
        }) : <span className="grid h-20 w-20 place-items-center rounded-2xl bg-surface text-3xl font-black text-brand shadow-lg ring-1 ring-black/10">{title.trim().charAt(0).toUpperCase()}</span>}
        <span className="absolute left-3 top-3 z-10"><Badge tone={OVERALL_TONE[overall]} className="!bg-surface">{OVERALL_LABEL[overall]}</Badge></span>
      </Link>
      <div className="p-4 flex-1 flex flex-col gap-3">
        <Link href={href} className="block">
          <p className="font-semibold truncate hover:text-brand">{title}</p>
          <p className="text-xs text-muted truncate">{meta}</p>
          <p className="mt-1 text-xs text-muted"><KindChips kinds={kinds} /></p>
        </Link>
        <div>
          <div className="flex h-2 overflow-hidden rounded-full bg-surface-2"><span className="bg-emerald-500" style={{ width: `${(ok / Math.max(1, total)) * 100}%` }} /><span className="bg-brand" style={{ width: `${(change / Math.max(1, total)) * 100}%` }} /></div>
          <p className="mt-1.5 flex items-center gap-3 text-[11px] text-muted"><span className="inline-flex items-center gap-1"><Check size={12} className="text-emerald-500" />{ok} {ok === 1 ? "aprovado" : "aprovados"}</span><span className="inline-flex items-center gap-1"><PencilLine size={11} className="text-brand" />{change} {change === 1 ? "ajuste" : "ajustes"}</span><span className="ml-auto">{fmtRelative(when)}</span></p>
        </div>
        <div className="mt-auto flex gap-2">
          <Link href={href} className="btn-secondary btn-sm flex-1">Abrir</Link>
          {total > 0 && <CopyLink path={link} base={publicBase()} />}
        </div>
      </div>
    </li>
  );
}

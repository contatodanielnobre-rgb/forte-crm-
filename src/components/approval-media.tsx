/* Mostra um item das aprovações: arte (imagem) ou vídeo. Usado no CRM e no link do cliente. */
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  kind: string | null | undefined;
  src: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  loading?: "lazy" | "eager";
  /** vídeo com controles para assistir; sem isso o vídeo vira uma miniatura parada com o ícone de play */
  play?: boolean;
  draggable?: boolean;
}

export function Media({ kind, src, alt = "", className, style, loading, play, draggable }: Props) {
  if (kind !== "VIDEO") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} loading={loading} draggable={draggable} className={className} style={style} />;
  }
  if (play) {
    return <video src={src} controls playsInline preload="metadata" aria-label={alt || "Vídeo"} className={cn("bg-black", className)} style={style} data-testid="media-video" />;
  }
  // #t=0.5 faz o navegador mostrar um quadro do começo do vídeo como capa
  return (
    <span className={cn("relative inline-block overflow-hidden bg-black align-top", className)} style={style}>
      <video src={src ? `${src}${src.includes("#") ? "" : "#t=0.5"}` : undefined} muted playsInline preload="metadata" tabIndex={-1} aria-hidden className="pointer-events-none h-full w-full object-cover" />
      <span className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-black/60 text-white ring-2 ring-white/80"><Play size={16} className="ml-0.5" fill="currentColor" /></span>
      </span>
      {alt && <span className="sr-only">{alt}</span>}
    </span>
  );
}

import { cn } from "@/lib/utils";

/** Logo oficial horizontal: ícone vermelho + "FORTE COMPANY" em branco (para fundos escuros). */
export function BrandLogo({ size = 28, className, textClassName, iconOnly }: { size?: number; className?: string; textClassName?: string; iconOnly?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo-icon.png" alt={iconOnly ? "Forte Company" : ""} width={size} height={Math.round(size * 0.96)} draggable={false} className="shrink-0" style={{ width: size, height: "auto" }} />
      {!iconOnly && (
        <span className={cn("font-bold uppercase leading-none tracking-[0.09em] text-white whitespace-nowrap", textClassName)} style={{ fontSize: Math.round(size * 0.62) }}>
          Forte Company
        </span>
      )}
    </span>
  );
}

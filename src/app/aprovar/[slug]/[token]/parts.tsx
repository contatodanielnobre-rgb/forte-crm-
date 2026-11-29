/* Peças da página do cliente que não precisam de estado. */
import { cn } from "@/lib/utils";

export function Brand({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/logo-full.png" alt="Forte Company · Marketing e Vendas" width={1022} height={350} draggable={false} className={cn("w-auto select-none", className)} />;
}

export function Unavailable({ title = "Link indisponível", text = "Este endereço não existe ou foi encerrado. Peça um novo link à Forte Company." }: { title?: string; text?: string }) {
  return (
    <main className="min-h-dvh bg-white text-zinc-900 [color-scheme:light] flex flex-col items-center justify-center px-6 text-center" data-testid="apv-gone">
      <Brand className="h-24" />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 max-w-sm text-zinc-500">{text}</p>
    </main>
  );
}

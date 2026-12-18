"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui";
import { useToast } from "@/components/toast";
import { deleteAvatar, uploadAvatar } from "./avatar-actions";

const SIZE = 512;

/** Recorta no centro em quadrado e reduz para 512×512 JPEG: foto de celular de 5–10 MB vira ~60 KB. */
async function squareJpeg(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("Não consegui abrir essa imagem. Use uma foto JPG ou PNG.")); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(SIZE, side);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Não foi possível preparar a imagem."))), "image/jpeg", 0.88));
  } finally { URL.revokeObjectURL(url); }
}

export function AvatarUpload({ name, src }: { name: string; src: string | null }) {
  const toast = useToast(); const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.push("Escolha um arquivo de imagem.", "error"); return; }
    start(async () => {
      try {
        const blob = await squareJpeg(file);
        setPreview(URL.createObjectURL(blob));
        const fd = new FormData(); fd.set("avatar", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
        const r = await uploadAvatar(fd);
        if (!r.ok) throw new Error(r.error);
        toast.push("Foto atualizada.");
        router.refresh();
      } catch (err) { setPreview(null); toast.push((err as Error).message, "error"); }
    });
  };
  const remove = () => {
    if (!confirm("Remover sua foto de perfil?")) return;
    start(async () => { await deleteAvatar(); setPreview(null); toast.push("Foto removida."); router.refresh(); });
  };

  const shown = preview ?? src;
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => input.current?.click()} disabled={pending} aria-label="Trocar foto de perfil"
        className="relative group rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <Avatar name={name} src={shown} size={72} />
        <span className="absolute inset-0 rounded-full grid place-items-center bg-black/55 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition">
          {pending ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
        </span>
        <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-brand text-white grid place-items-center border-2 border-surface"><Camera size={13} /></span>
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/*" className="hidden" onChange={pick} />
      <div className="flex flex-col gap-1">
        <button type="button" className="btn-secondary btn-sm" onClick={() => input.current?.click()} disabled={pending}>{shown ? "Trocar foto" : "Adicionar foto"}</button>
        {shown && <button type="button" className="text-xs text-muted hover:text-fg inline-flex items-center gap-1" onClick={remove} disabled={pending}><Trash2 size={12} />Remover</button>}
      </div>
    </div>
  );
}

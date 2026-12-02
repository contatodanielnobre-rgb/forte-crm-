"use client";
import { Copy } from "lucide-react";
import { useToast } from "@/components/toast";

export function CopyText({ text, label }: { text: string; label: string }) {
  const toast = useToast();
  return <button type="button" className="btn-secondary" onClick={() => navigator.clipboard?.writeText(text).then(() => toast.push("Link copiado!"), () => toast.push(text))}><Copy size={16} /> {label}</button>;
}

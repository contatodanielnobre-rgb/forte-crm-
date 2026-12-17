"use server";
import { book, BookingError } from "@/lib/agendar/service";

export type BookState = { error?: string; values?: Record<string, string>; done?: { when: string; link: string | null } } | undefined;

/** Confirma o agendamento da página pública /agendar. */
export async function bookMeeting(meta: { origem: string | null }, _: BookState, fd: FormData): Promise<BookState> {
  const values = Object.fromEntries(fd.entries()) as Record<string, string>;
  if (values.website) return { done: { when: "", link: null } }; // campo-isca contra robôs
  try {
    const r = await book({ nome: values.nome ?? "", whatsapp: values.whatsapp ?? "", email: values.email ?? "", motivo: values.motivo ?? "", startAt: values.startAt ?? "" }, { origem: meta.origem });
    return { done: { when: r.when, link: r.link } };
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message, values };
    console.error("[agendar]", e);
    return { error: "Não conseguimos concluir o agendamento agora. Tente novamente em instantes.", values };
  }
}

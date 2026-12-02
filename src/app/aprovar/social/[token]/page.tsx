/* Página que o cliente abre pelo link enviado no grupo do WhatsApp: sem login, com a marca da Forte Company. */
import type { Metadata, Viewport } from "next";
import { findByToken, itemsOf, markViewed, publicView } from "@/lib/social/core";
import { getSession } from "@/lib/auth";
import { Unavailable } from "../../[slug]/[token]/parts";
import { SocialReview } from "./view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "Aprovação de conteúdo · Forte Company" },
  description: "Leia os roteiros, veja o material e aprove ou peça alterações.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default async function SocialApprovalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ etapa?: string }> }) {
  const [{ token }, { etapa }] = await Promise.all([params, searchParams]);
  const c = await findByToken(token);
  if (!c) return <Unavailable />;
  const data = await publicView(c, await itemsOf(c.id));
  const staff = !!(await getSession());
  if (!staff) await markViewed(c);
  const hasDelivery = data.items.some((i) => i.stage === "ENTREGA");
  return <SocialReview token={token} initial={data} staff={staff} start={etapa === "entrega" && hasDelivery ? "ENTREGA" : "ROTEIRO"} />;
}

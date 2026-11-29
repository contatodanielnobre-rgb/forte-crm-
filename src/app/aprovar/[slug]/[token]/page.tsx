/* Página que o cliente abre pelo link: sem login, sempre em branco, com a marca da Forte Company. */
import type { Metadata, Viewport } from "next";
import { findByToken, publicView, slidesOf } from "@/lib/approvals/core";
import { getSession } from "@/lib/auth";
import { Unavailable } from "./parts";
import { Review } from "./review";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "Aprovação de carrossel · Forte Company" },
  description: "Veja os slides, aprove ou peça ajustes.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default async function ApprovalPage({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { token } = await params;
  const a = await findByToken(token);
  if (!a) return <Unavailable />;
  const data = await publicView(a, await slidesOf(a.id));
  const staff = !!(await getSession());
  return <Review token={token} initial={data} staff={staff} />;
}

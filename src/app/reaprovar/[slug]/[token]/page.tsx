/* Link de reaprovação: a mesma revisão, abrindo direto nos slides que voltaram ajustados. */
import type { Metadata, Viewport } from "next";
export { default } from "../../../aprovar/[slug]/[token]/page";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { themeColor: "#ffffff" };
export const metadata: Metadata = {
  title: { absolute: "Reaprovação · Forte Company" },
  description: "Fizemos os ajustes que você pediu. Confira e aprove.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

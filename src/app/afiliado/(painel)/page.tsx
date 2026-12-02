import { notFound } from "next/navigation";
import { requireAffiliate } from "@/lib/affiliates/session";
import { getPanelData } from "@/lib/affiliates/core";
import { appOrigin } from "@/lib/affiliates/origin";
import { AffiliatePanel } from "@/components/affiliates/panel";

export const dynamic = "force-dynamic";

export default async function AffiliateHome() {
  const a = await requireAffiliate();
  const data = await getPanelData(a.id);
  if (!data) notFound();
  return <AffiliatePanel data={data} origin={await appOrigin()} mode="affiliate" />;
}

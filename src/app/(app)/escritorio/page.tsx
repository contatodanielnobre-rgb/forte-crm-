import { requirePage } from "@/lib/auth";
import { loadOfficeData } from "./data";
import { Office } from "./office";

export const metadata = { title: "Escritório virtual · FORTE CRM" };
export const dynamic = "force-dynamic";

export default async function EscritorioPage() {
  const user = await requirePage("dashboard.view");
  const data = await loadOfficeData(user);
  return <Office data={data} />;
}

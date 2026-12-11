import { listProspects } from "./actions";
import { ProspeccaoBoard } from "./prospeccao-board";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Prospecção · FORTE CRM" };

export default async function ProspeccaoPage() {
  await requireUser();
  const prospects = await listProspects();
  return (
    <div className="p-6 h-full flex flex-col">
      <ProspeccaoBoard initialProspects={prospects} />
    </div>
  );
}

"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Building2, Loader2 } from "lucide-react";

/** Campo "Cliente (BM)": troca o grupo de contas de anúncios exibido no painel. */
export function BmSelect({ groups, value, days }: { groups: { name: string; count: number }[]; value: string; days: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="inline-flex items-center gap-1.5 text-muted whitespace-nowrap"><Building2 size={15} />Cliente (BM)</span>
      <select className="input h-10 min-w-[220px]" value={value} disabled={pending}
        onChange={(e) => start(() => router.push(`/trafego?bm=${encodeURIComponent(e.target.value)}&dias=${days}`))}>
        {groups.map((g) => <option key={g.name} value={g.name}>{g.name} ({g.count} {g.count === 1 ? "conta" : "contas"})</option>)}
      </select>
      {pending && <Loader2 size={16} className="animate-spin text-muted" />}
    </label>
  );
}

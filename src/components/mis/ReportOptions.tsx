"use client";

import { useQueryUpdater } from "@/components/ui/ListControls";
import type { ReportOption } from "@/lib/domain/mis-reports";

/** A report's own options (e.g. "Short now" on the stock report), kept in the URL next to the common filters. */
export function ReportOptions({ options, values }: { options: ReportOption[]; values: Record<string, string> }) {
  const { update, pending } = useQueryUpdater();
  return (
    <div className={pending ? "opacity-60" : undefined}>
      {options.map((o) => (
        <label key={o.key} className="flex items-center gap-2 text-sm text-gray-600">
          {o.label}
          <select className="input w-auto py-1.5" value={values[o.key]} onChange={(e) => update({ [o.key]: e.target.value === o.choices[0].value ? null : e.target.value })}>
            {o.choices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

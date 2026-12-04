"use client";

// Section navigation for Sampling MIS & Reports. Links carry the common
// filters, so switching between the dashboard and a report keeps the view.

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { MIS_FILTER_KEYS } from "@/lib/domain/mis";
import { MIS_REPORTS, REPORT_KEYS } from "@/lib/domain/mis-reports";
import { cn } from "@/lib/utils";

export function MisTabs() {
  const pathname = usePathname();
  const sp = useSearchParams();
  const q = new URLSearchParams();
  for (const k of MIS_FILTER_KEYS) {
    const v = sp.get(k);
    if (v) q.set(k, v);
  }
  const qs = q.toString() ? `?${q}` : "";
  const tabs = [{ href: "/mis", label: "KPIs & Charts" }, ...REPORT_KEYS.map((k) => ({ href: `/mis/reports/${k}`, label: MIS_REPORTS[k].nav }))];
  return (
    <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-gray-200 px-1" aria-label="MIS sections">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={`${t.href}${qs}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition",
              active ? "border-brand text-brand" : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

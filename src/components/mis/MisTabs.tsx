"use client";

// Section navigation for Sampling MIS & Reports. Links carry the common
// filters, so switching between the dashboard and a report keeps the view.

import { usePathname, useSearchParams } from "next/navigation";
import { TabNav } from "@/components/layout/SectionTabs";
import { MIS_FILTER_KEYS } from "@/lib/domain/mis";
import { MIS_REPORTS, REPORT_KEYS } from "@/lib/domain/mis-reports";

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
  return <TabNav label="MIS sections" tabs={tabs.map((t) => ({ href: `${t.href}${qs}`, label: t.label, active: pathname === t.href }))} />;
}

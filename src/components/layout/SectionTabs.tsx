"use client";

// The tab row under a page header: the pages of one sidebar section.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_SECTIONS, tabActive, type NavSection } from "./navigation";

export function TabNav({ tabs, label }: { tabs: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-gray-200 px-1" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition",
            t.active ? "border-brand text-brand" : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function SectionTabs({ section }: { section: NavSection["key"] }) {
  const pathname = usePathname();
  const s = NAV_SECTIONS.find((x) => x.key === section)!;
  return <TabNav label={`${s.label} pages`} tabs={s.tabs.map((t) => ({ href: t.href, label: t.label, active: tabActive(pathname, t) }))} />;
}

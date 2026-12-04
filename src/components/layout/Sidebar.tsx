"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_SECTIONS, inSection } from "./navigation";

export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed left-3 top-3 z-40 rounded-lg border border-gray-200 bg-white p-2 shadow-sm lg:hidden print:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-5 w-5" />
      </button>
      {open && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col bg-pacific-dark text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 print:hidden",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-5 pb-4 pt-5">
          <Link href="/mis" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-500 text-sm font-bold">S</span>
            <span>
              <span className="block text-sm font-semibold leading-tight">Sampling ERP</span>
              <span className="block text-[11px] text-pacific-mid">Quartz · Slabs · Tiles</span>
            </span>
          </Link>
          <button type="button" className="rounded p-1 text-pacific-mid hover:text-white lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-6 pt-2" aria-label="Main">
          {NAV_SECTIONS.map((section) => {
            const active = inSection(pathname, section);
            const Icon = section.icon;
            return (
              <Link
                key={section.key}
                href={section.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "mb-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm transition",
                  active ? "bg-brand-600 font-medium text-white" : "text-pacific-light/80 hover:bg-white/5 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {section.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 px-5 py-3 text-[11px] text-pacific-mid">Sampling In-charge · Phase 1</div>
      </aside>
    </>
  );
}

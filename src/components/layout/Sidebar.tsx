"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeftRight,
  Boxes,
  ChartColumn,
  ClipboardList,
  Droplet,
  FilePlus2,
  History,
  Layers,
  LayoutDashboard,
  Menu,
  Palette,
  PackagePlus,
  PackageSearch,
  Search,
  Upload,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

// The navigation is a plain list of sections so new modules (reports, KPIs …)
// are added here without touching any page.
const NAV: { title: string; items: { href: string; label: string; icon: React.ComponentType<{ className?: string }> }[] }[] = [
  { title: "Overview", items: [{ href: "/", label: "Dashboard", icon: LayoutDashboard }] },
  {
    title: "Requests",
    items: [
      { href: "/request-form", label: "Request Form", icon: FilePlus2 },
      { href: "/uploads", label: "Request Upload", icon: Upload },
      { href: "/requests", label: "Request Management", icon: ClipboardList },
      { href: "/history", label: "Request History / Search", icon: Search },
    ],
  },
  {
    title: "Inventory",
    items: [
      { href: "/inventory", label: "Stock Balance", icon: Boxes },
      { href: "/inventory/add", label: "Add / Adjust Stock", icon: PackagePlus },
      { href: "/inventory/transactions", label: "Stock Transactions", icon: ArrowLeftRight },
    ],
  },
  {
    title: "Sampling MIS & Reports",
    items: [
      { href: "/mis", label: "KPIs & Charts", icon: ChartColumn },
      { href: "/mis/reports/colours", label: "Colour-wise Analysis", icon: Droplet },
      { href: "/mis/reports/series", label: "Series-wise Analysis", icon: Layers },
      { href: "/mis/reports/customers", label: "Customer-wise Analysis", icon: Users },
      { href: "/mis/reports/salespersons", label: "Salesperson-wise Analysis", icon: UserRound },
      { href: "/mis/reports/stock", label: "Stock Movement & Shortage", icon: PackageSearch },
    ],
  },
  {
    title: "Masters",
    items: [
      { href: "/colours", label: "Colour Master", icon: Palette },
      { href: "/uploads/history", label: "Upload History", icon: History },
    ],
  },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href === "/inventory") return pathname === "/inventory";
  if (href === "/uploads") return pathname === "/uploads";
  if (href === "/mis") return pathname === "/mis";
  return pathname === href || pathname.startsWith(href + "/");
}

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
          <Link href="/" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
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
        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          {NAV.map((section) => (
            <div key={section.title} className="mt-4">
              <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-pacific-mid/80">{section.title}</div>
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "mb-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition",
                      active ? "bg-white/12 bg-brand-600 font-medium text-white" : "text-pacific-light/80 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/10 px-5 py-3 text-[11px] text-pacific-mid">Sampling In-charge · Phase 1</div>
      </aside>
    </>
  );
}

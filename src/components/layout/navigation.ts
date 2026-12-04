// The app's navigation in one place: six sidebar sections, in the order the
// work flows (requests come in → are managed → are dispatched; stock, MIS and
// the colour master support them). Each section groups its pages as tabs.
// URLs stay as they are; a page only says which section it is in.

import { Boxes, ChartColumn, ClipboardList, Inbox, Palette, Truck } from "lucide-react";

export type NavTab = { href: string; label: string; /** Match this URL only, not pages below it. */ exact?: boolean };

export type NavSection = {
  key: "intake" | "requests" | "dispatches" | "inventory" | "mis" | "colours";
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  /** URL prefixes that belong to this section (for the sidebar highlight). */
  paths: string[];
  tabs: NavTab[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    key: "intake",
    label: "Request Intake",
    href: "/uploads",
    icon: Inbox,
    paths: ["/uploads", "/request-form"],
    tabs: [
      { href: "/uploads", label: "Request Upload", exact: true },
      { href: "/request-form", label: "Request Form" },
      { href: "/uploads/history", label: "Upload History" },
    ],
  },
  {
    key: "requests",
    label: "Request Management",
    href: "/requests",
    icon: ClipboardList,
    paths: ["/requests", "/history"],
    tabs: [
      { href: "/requests", label: "All Requests" },
      { href: "/history", label: "Request History / Search" },
    ],
  },
  // A single page: dispatches are recorded on a request's page, and listed here.
  { key: "dispatches", label: "Dispatch Tracking", href: "/dispatches", icon: Truck, paths: ["/dispatches"], tabs: [] },
  {
    key: "inventory",
    label: "Inventory",
    href: "/inventory",
    icon: Boxes,
    paths: ["/inventory"],
    tabs: [
      { href: "/inventory", label: "Stock Balance", exact: true },
      { href: "/inventory/add", label: "Add / Adjust Stock" },
      { href: "/inventory/transactions", label: "Stock Transactions" },
    ],
  },
  // Its tabs (KPIs & Charts + the reports) come from the report catalogue and keep the filters: see MisTabs.
  { key: "mis", label: "Sampling MIS & Reports", href: "/mis", icon: ChartColumn, paths: ["/mis"], tabs: [] },
  { key: "colours", label: "Colour Master", href: "/colours", icon: Palette, paths: ["/colours"], tabs: [] },
];

export const inSection = (pathname: string, s: NavSection) => s.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export const tabActive = (pathname: string, t: NavTab) => pathname === t.href || (!t.exact && pathname.startsWith(`${t.href}/`));

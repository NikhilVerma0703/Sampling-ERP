"use client";

// URL-driven list controls: search, filters, sorting and pagination live in the
// query string, so a filtered list can be refreshed, bookmarked or shared, and
// the server does the filtering (scales past what fits in the browser).

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function useQueryUpdater() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const update = (changes: Record<string, string | null | undefined>, resetPage = true) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v == null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (resetPage && !("page" in changes)) next.delete("page");
    const qs = next.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  return { update, sp, pending };
}

export function SearchBox({ placeholder = "Search…", paramKey = "q", className }: { placeholder?: string; paramKey?: string; className?: string }) {
  const { update, sp } = useQueryUpdater();
  const current = sp.get(paramKey) ?? "";
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);
  useEffect(() => {
    if (value === current) return;
    const t = setTimeout(() => update({ [paramKey]: value.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <input className="input pl-8 pr-8" placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
      {value && (
        <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700" onClick={() => setValue("")} aria-label="Clear search">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function FilterSelect({
  paramKey,
  options,
  placeholder,
  className,
}: {
  paramKey: string;
  options: { value: string; label: string }[];
  placeholder: string;
  className?: string;
}) {
  const { update, sp } = useQueryUpdater();
  return (
    <select className={cn("input w-auto min-w-[9rem]", className)} value={sp.get(paramKey) ?? ""} onChange={(e) => update({ [paramKey]: e.target.value || null })}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function DateFilter({ paramKey, label }: { paramKey: string; label: string }) {
  const { update, sp } = useQueryUpdater();
  return (
    <label className="flex items-center gap-1.5 text-xs text-gray-500">
      {label}
      <input type="date" className="input w-auto py-1.5" value={sp.get(paramKey) ?? ""} onChange={(e) => update({ [paramKey]: e.target.value || null })} />
    </label>
  );
}

export function ClearFilters({ keys }: { keys: string[] }) {
  const { update, sp } = useQueryUpdater();
  if (!keys.some((k) => sp.get(k))) return null;
  return (
    <button type="button" className="btn-ghost btn-sm" onClick={() => update(Object.fromEntries(keys.map((k) => [k, null])))}>
      <X className="h-3.5 w-3.5" /> Clear filters
    </button>
  );
}

/** Clickable column header that toggles ?sort=…&dir=… */
export function SortHeader({ label, sortKey, className, defaultDir = "asc" }: { label: string; sortKey: string; className?: string; defaultDir?: "asc" | "desc" }) {
  const { update, sp } = useQueryUpdater();
  const active = sp.get("sort") === sortKey;
  const dir = sp.get("dir") === "desc" ? "desc" : sp.get("dir") === "asc" ? "asc" : null;
  const Icon = !active ? ArrowUpDown : dir === "desc" ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      className={cn("inline-flex items-center gap-1 uppercase hover:text-gray-800", active && "text-gray-800", className)}
      onClick={() => update({ sort: sortKey, dir: active ? (dir === "asc" ? "desc" : "asc") : defaultDir })}
    >
      {label}
      <Icon className="h-3 w-3" />
    </button>
  );
}

export function Pagination({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  const { update, sp, pending } = useQueryUpdater();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 text-sm text-gray-600", pending && "opacity-60")}>
      <div>
        {from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")} of <span className="font-medium">{total.toLocaleString("en-IN")}</span>
      </div>
      <div className="flex items-center gap-2">
        <select className="input w-auto py-1" value={sp.get("pageSize") ?? String(pageSize)} onChange={(e) => update({ pageSize: e.target.value })}>
          {[10, 25, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} / page
            </option>
          ))}
        </select>
        <button type="button" className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) }, false)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="tabular-nums">
          {page} / {pages}
        </span>
        <button type="button" className="btn-secondary btn-sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) }, false)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

"use client";

// URL-driven list controls: search, filters, sorting and pagination live in the
// query string, so a filtered list can be refreshed, bookmarked or shared, and
// the server does the filtering (scales past what fits in the browser).
//
// Inside a <FilterForm>, SearchBox / FilterSelect / DateFilter only collect
// changes; Apply Filters (or Enter) applies them all together and Clear
// Filters removes them all. Sorting and paging still apply straight away.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Filter, Search, X } from "lucide-react";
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

type FilterDraft = {
  value: (key: string) => string;
  set: (key: string, value: string) => void;
  /** Changed here but not applied yet. */
  changed: (key: string) => boolean;
};
const FilterContext = createContext<FilterDraft | null>(null);

/** The surrounding FilterForm's not-yet-applied values: for a control that depends on another (Series → Colour). */
export function useFilterDraft() {
  const f = useContext(FilterContext);
  if (!f) throw new Error("useFilterDraft must be used inside a FilterForm");
  return f;
}

/** Marks a control whose value is changed but not applied yet. */
export const UNAPPLIED = "border-amber-400 bg-amber-50/40";

/**
 * A filter bar. Every control inside it is collected and applied together
 * with Apply Filters (or Enter in a text box); Clear Filters removes them all
 * (and `clearAlso`, e.g. the sort order). Any combination of filters works.
 */
export function FilterForm({ keys, clearAlso = [], children }: { keys: string[]; clearAlso?: string[]; children: React.ReactNode }) {
  const { update, sp, pending } = useQueryUpdater();
  const appliedKey = keys.map((k) => `${k}=${sp.get(k) ?? ""}`).join("&");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const applied = useMemo(() => Object.fromEntries(keys.map((k) => [k, sp.get(k) ?? ""])) as Record<string, string>, [appliedKey]);
  const [draft, setDraft] = useState<Record<string, string>>(applied);
  // The URL changed (applied, cleared, back button): show what is applied now.
  useEffect(() => setDraft(applied), [applied]);

  const changed = (k: string) => (draft[k] ?? "").trim() !== (applied[k] ?? "");
  const dirty = keys.some(changed);
  const active = keys.filter((k) => applied[k]).length;
  const canClear = active > 0 || dirty || clearAlso.some((k) => sp.get(k));

  const apply = () => update(Object.fromEntries(keys.map((k) => [k, (draft[k] ?? "").trim() || null])));
  const clear = () => {
    setDraft(Object.fromEntries(keys.map((k) => [k, ""])));
    update(Object.fromEntries([...keys, ...clearAlso].map((k) => [k, null])));
  };
  const ctx: FilterDraft = { value: (k) => draft[k] ?? "", set: (k, v) => setDraft((d) => ({ ...d, [k]: v })), changed };

  return (
    <FilterContext.Provider value={ctx}>
      <form
        className="contents"
        aria-label="Filters"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        {children}
        <FilterButtons dirty={dirty} active={active} canClear={canClear} pending={pending} onClear={clear} />
      </form>
    </FilterContext.Provider>
  );
}

/** Apply Filters / Clear Filters, shared by every filter bar. Apply submits the surrounding form. */
export function FilterButtons({ dirty, active, canClear, pending, onClear }: { dirty: boolean; active: number; canClear: boolean; pending?: boolean; onClear: () => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="submit"
        className={cn("btn-sm", dirty ? "btn-primary" : "btn-secondary")}
        disabled={pending}
        title={dirty ? "Some filters are changed but not applied yet" : "Apply the filters (or press Enter)"}
      >
        <Filter className="h-3.5 w-3.5" /> Apply Filters
        {dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-label="not applied yet" />}
      </button>
      <button type="button" className="btn-ghost btn-sm" onClick={onClear} disabled={!canClear || pending}>
        <X className="h-3.5 w-3.5" /> Clear Filters{active > 0 && <span className="text-gray-400">({active})</span>}
      </button>
    </div>
  );
}

export function SearchBox(props: { placeholder?: string; paramKey?: string; className?: string }) {
  const f = useContext(FilterContext);
  if (!f) return <InstantSearchBox {...props} />;
  const { placeholder = "Search…", paramKey = "q", className } = props;
  const value = f.value(paramKey);
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <input className={cn("input pl-8 pr-8", f.changed(paramKey) && UNAPPLIED)} placeholder={placeholder} value={value} onChange={(e) => f.set(paramKey, e.target.value)} />
      {value && (
        <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700" onClick={() => f.set(paramKey, "")} aria-label="Clear search">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function InstantSearchBox({ placeholder = "Search…", paramKey = "q", className }: { placeholder?: string; paramKey?: string; className?: string }) {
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
  const f = useContext(FilterContext);
  return (
    <select
      className={cn("input w-auto min-w-[9rem]", f?.changed(paramKey) && UNAPPLIED, className)}
      value={f ? f.value(paramKey) : (sp.get(paramKey) ?? "")}
      onChange={(e) => (f ? f.set(paramKey, e.target.value) : update({ [paramKey]: e.target.value || null }))}
    >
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
  const f = useContext(FilterContext);
  return (
    <label className="flex items-center gap-1.5 text-xs text-gray-500">
      {label}
      <input
        type="date"
        className={cn("input w-auto py-1.5", f?.changed(paramKey) && UNAPPLIED)}
        value={f ? f.value(paramKey) : (sp.get(paramKey) ?? "")}
        onChange={(e) => (f ? f.set(paramKey, e.target.value) : update({ [paramKey]: e.target.value || null }))}
      />
    </label>
  );
}

/** Clickable column header that toggles ?sort=…&dir=… */
export function SortHeader({
  label,
  sortKey,
  className,
  defaultDir = "asc",
  isDefault,
}: {
  label: string;
  sortKey: string;
  className?: string;
  defaultDir?: "asc" | "desc";
  /** The list's own order when no column is picked: shown as the active sort then. */
  isDefault?: boolean;
}) {
  const { update, sp } = useQueryUpdater();
  const byDefault = !!isDefault && !sp.get("sort");
  const active = sp.get("sort") === sortKey || byDefault;
  const dir = sp.get("dir") === "desc" ? "desc" : sp.get("dir") === "asc" ? "asc" : byDefault ? defaultDir : null;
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

"use client";

// ONE field for colour selection: Series → Colour Code → Colour Name, searchable,
// multi-select. Series and code are shown next to every name so similar names
// are never confused. A colour can be selected only once (it is a set).

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterColours, groupBySeries, type PickerColour } from "./colour-search";

export function ColourMultiSelect({
  colours,
  selected,
  onChange,
  onAddNew,
  invalid,
}: {
  colours: PickerColour[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onAddNew?: (typed: string) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState<string>("");
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const byId = useMemo(() => new Map(colours.map((c) => [c.id, c])), [colours]);
  const seriesNames = useMemo(() => Array.from(new Set(colours.map((c) => c.seriesName))), [colours]);
  // Names used in more than one series: their chips name the series too.
  const sharedNames = useMemo(() => {
    const count = new Map<string, number>();
    for (const c of colours) count.set(c.name.toLowerCase(), (count.get(c.name.toLowerCase()) ?? 0) + 1);
    return new Set(Array.from(count).filter(([, n]) => n > 1).map(([k]) => k));
  }, [colours]);

  const visible = useMemo(
    () => filterColours(series ? colours.filter((c) => c.seriesName === series) : colours, query),
    [colours, query, series],
  );
  const groups = useMemo(() => groupBySeries(visible), [visible]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    setTimeout(() => searchRef.current?.focus(), 0);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = (id: string) => onChange(selectedSet.has(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const allVisibleSelected = visible.length > 0 && visible.every((c) => selectedSet.has(c.id));
  const selectAllVisible = () => {
    if (allVisibleSelected) onChange(selected.filter((id) => !visible.some((v) => v.id === id)));
    else onChange([...selected, ...visible.filter((v) => !selectedSet.has(v.id)).map((v) => v.id)]);
  };

  return (
    <div
      className="relative"
      ref={ref}
      onKeyDown={(e) => {
        // Escape closes the list wherever focus is inside it (search box or an option).
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-invalid={invalid}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") && setOpen(true)}
        className={cn(
          "input flex min-h-[42px] cursor-pointer flex-wrap items-center gap-1.5 py-1.5 pr-9",
          open && "border-brand-500 ring-2 ring-brand-200",
        )}
      >
        {selected.length === 0 && <span className="text-gray-400">Search and select colours…</span>}
        {selected.slice(0, 12).map((id) => {
          const c = byId.get(id);
          if (!c) return null;
          return (
            <span key={id} title={`${c.name} · ${c.seriesName}${c.code ? ` · ${c.code}` : ""}`} className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-xs text-brand-800 ring-1 ring-brand-200">
              {c.code && <span className="font-mono text-[10px] text-brand-500">{c.code}</span>}
              {c.name}
              {sharedNames.has(c.name.toLowerCase()) && <span className="text-[10px] text-brand-500">· {c.seriesName}</span>}
              <button
                type="button"
                className="ml-0.5 rounded text-brand-400 hover:text-red-600"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(id);
                }}
                aria-label={`Remove ${c.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        {selected.length > 12 && <span className="text-xs text-gray-500">+{selected.length - 12} more</span>}
        <span className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          {selected.length > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white">{selected.length}</span>}
          <ChevronDown className="h-4 w-4 text-gray-400" />
        </span>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1 rounded-lg border border-gray-200 bg-white shadow-xl">
          <div className="space-y-2 border-b border-gray-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                ref={searchRef}
                className="input pl-8"
                placeholder="Type a name, code or series…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && visible.length === 1) {
                    e.preventDefault();
                    toggle(visible[0].id);
                    setQuery("");
                  }
                }}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <SeriesChip active={!series} onClick={() => setSeries("")}>
                All series
              </SeriesChip>
              {seriesNames.map((s) => (
                <SeriesChip key={s} active={series === s} onClick={() => setSeries(s)}>
                  {s}
                </SeriesChip>
              ))}
            </div>
            <div className="flex items-center justify-between text-xs">
              <button type="button" className="font-medium text-brand hover:underline disabled:text-gray-300" onClick={selectAllVisible} disabled={visible.length === 0}>
                {allVisibleSelected ? "Unselect" : "Select"} all {visible.length} shown
              </button>
              <span className="text-gray-500">
                {selected.length} selected
                {selected.length > 0 && (
                  <button type="button" className="ml-2 text-red-600 hover:underline" onClick={() => onChange([])}>
                    Clear
                  </button>
                )}
              </span>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto py-1">
            {groups.length === 0 && <div className="px-3 py-6 text-center text-sm text-gray-500">No colour matches “{query}”.</div>}
            {groups.map((g) => (
              <div key={g.series}>
                <div className="sticky top-0 z-10 bg-gray-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  {g.series} <span className="font-normal normal-case">({g.colours.length})</span>
                </div>
                {g.colours.map((c) => {
                  const on = selectedSet.has(c.id);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => toggle(c.id)}
                      className={cn("flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm hover:bg-brand-50/60", on && "bg-brand-50")}
                    >
                      <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded border", on ? "border-brand bg-brand text-white" : "border-gray-300")}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      <span className="w-12 shrink-0 font-mono text-xs text-gray-500">{c.code ?? "—"}</span>
                      <span className="flex-1 truncate">{c.name}</span>
                      {c.status === "DISCONTINUED" && <span className="text-[10px] uppercase text-amber-600">Discontinued</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {onAddNew && (
            <div className="border-t border-gray-100 p-2">
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-brand hover:bg-brand-50"
                onClick={() => {
                  setOpen(false);
                  onAddNew(query);
                }}
              >
                <Plus className="h-4 w-4" /> Add New Colour{query ? ` “${query}”` : ""}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SeriesChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("rounded-full px-2.5 py-0.5 text-xs ring-1 ring-inset", active ? "bg-brand text-white ring-brand" : "bg-white text-gray-600 ring-gray-200 hover:bg-gray-50")}
    >
      {children}
    </button>
  );
}

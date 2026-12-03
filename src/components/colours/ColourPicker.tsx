"use client";

// Single-colour searchable picker, used wherever one colour is chosen
// (stock lines, upload corrections, editing a request line).

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterColours, type PickerColour } from "./colour-search";

export function ColourPicker({
  colours,
  value,
  onChange,
  onAddNew,
  invalid,
  placeholder = "Search colour…",
  className,
  suggestions,
}: {
  colours: PickerColour[];
  value: string | null | undefined;
  onChange: (id: string) => void;
  onAddNew?: (typed: string) => void;
  invalid?: boolean;
  placeholder?: string;
  className?: string;
  /** Shown first, e.g. the closest spellings for an unrecognised colour. */
  suggestions?: PickerColour[];
}) {
  const current = colours.find((c) => c.id === value);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const filtered = filterColours(colours, query).slice(0, 80);
    if (!query && suggestions?.length) {
      const ids = new Set(suggestions.map((s) => s.id));
      return [...suggestions, ...filtered.filter((c) => !ids.has(c.id))];
    }
    return filtered;
  }, [colours, query, suggestions]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  useEffect(() => setActive(0), [query]);

  const choose = (c: PickerColour) => {
    onChange(c.id);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className={cn("relative", className)} ref={ref}>
      <div className="relative">
        <input
          className="input pr-8"
          aria-invalid={invalid}
          placeholder={current ? "" : placeholder}
          value={open ? query : current ? `${current.name} · ${current.seriesName}${current.code ? ` · ${current.code}` : ""}` : ""}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && open && list[active]) {
              e.preventDefault();
              choose(list[active]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      </div>
      {open && (
        <div className="absolute left-0 z-50 mt-1 max-h-72 w-full min-w-[18rem] overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-xl">
          {!query && suggestions && suggestions.length > 0 && <div className="px-3 py-1 text-[11px] font-semibold uppercase text-amber-600">Did you mean</div>}
          {list.length === 0 && <div className="px-3 py-3 text-sm text-gray-500">No match.</div>}
          {list.map((c, i) => (
            <button
              type="button"
              key={c.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c)}
              className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm", i === active ? "bg-brand-50" : "hover:bg-gray-50", c.id === value && "font-medium")}
            >
              <span className="w-11 shrink-0 font-mono text-xs text-gray-500">{c.code ?? "—"}</span>
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-xs text-gray-400">{c.seriesName}</span>
            </button>
          ))}
          {onAddNew && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                onAddNew(query);
              }}
              className="flex w-full items-center gap-2 border-t border-gray-100 px-3 py-2 text-left text-sm font-medium text-brand hover:bg-brand-50"
            >
              <Plus className="h-4 w-4" /> Add New Colour{query ? ` “${query}”` : ""}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

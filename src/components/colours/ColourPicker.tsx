"use client";

// Single-colour searchable picker, used wherever one colour is chosen
// (stock lines, upload corrections, editing a request line).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const fieldRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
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
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // The list floats above the page (in document.body), so a table's or a
  // card's scroll area can't cut it off. It sits under the field, or above it
  // when there's more room there, and follows the field on scroll / resize.
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const update = (e?: Event) => {
      if (e && menuRef.current?.contains(e.target as Node)) return; // scrolling the list itself
      const r = fieldRef.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = below < 200 && above > below;
      const width = Math.max(r.width, 288);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      setPlace({
        position: "fixed",
        left,
        width,
        maxHeight: Math.max(120, Math.min(288, up ? above : below)),
        ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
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
          ref={fieldRef}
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
      {open && place && createPortal(
        <div ref={menuRef} style={place} className="z-[70] overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-xl">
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
        </div>,
        document.body,
      )}
    </div>
  );
}

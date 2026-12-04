"use client";

// One filter row above everything it scopes (KPIs, charts, report tables and
// exports). Filters live in the URL, so a view can be refreshed, bookmarked or
// shared, and moving between MIS pages keeps them.

import { useEffect, useState } from "react";
import { CalendarRange, X } from "lucide-react";
import { useQueryUpdater } from "@/components/ui/ListControls";
import { DEFAULT_PERIOD, MIS_FILTER_KEYS, PERIODS, type PeriodKey } from "@/lib/domain/mis";
import { cn } from "@/lib/utils";

type Lookups = { customers: string[]; salespersons: string[]; series: { id: string; name: string }[]; colours: { id: string; label: string }[] };

export function MisFilterBar({ lookups, range, description }: { lookups: Lookups; range: { from: string | null; to: string | null }; description: string[] }) {
  const { update, sp, pending } = useQueryUpdater();
  const period = (sp.get("period") as PeriodKey | null) ?? DEFAULT_PERIOD;
  const colourLabel = lookups.colours.find((c) => c.id === sp.get("colour"))?.label ?? "";
  const active = MIS_FILTER_KEYS.some((k) => k !== "period" && sp.get(k)) || period !== DEFAULT_PERIOD;

  return (
    <section className={cn("card p-3 transition-opacity", pending && "opacity-60")} aria-label="Filters">
      <div className="flex flex-wrap items-end gap-2.5">
        <Labelled label="Period" icon>
          <select
            className="input w-auto min-w-[10rem]"
            value={period}
            onChange={(e) => {
              const p = e.target.value as PeriodKey;
              // Custom starts from the range currently shown, so the dates are never blank.
              if (p === "custom") update({ period: p, from: range.from ?? null, to: range.to ?? null });
              else update({ period: p === DEFAULT_PERIOD ? null : p, from: null, to: null });
            }}
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </Labelled>
        {period === "custom" && (
          <>
            <Labelled label="From">
              <input type="date" className="input w-auto" value={sp.get("from") ?? ""} max={sp.get("to") ?? undefined} onChange={(e) => update({ from: e.target.value || null })} />
            </Labelled>
            <Labelled label="To">
              <input type="date" className="input w-auto" value={sp.get("to") ?? ""} min={sp.get("from") ?? undefined} onChange={(e) => update({ to: e.target.value || null })} />
            </Labelled>
          </>
        )}
        <ComboFilter label="Salesperson" listId="mis-salespersons" options={lookups.salespersons} value={sp.get("salesperson") ?? ""} onApply={(v) => update({ salesperson: v })} />
        <ComboFilter label="Customer" listId="mis-customers" options={lookups.customers} value={sp.get("customer") ?? ""} onApply={(v) => update({ customer: v })} wide />
        <Labelled label="Series">
          <select className="input w-auto min-w-[8rem]" value={sp.get("series") ?? ""} onChange={(e) => update({ series: e.target.value || null })}>
            <option value="">All series</option>
            {lookups.series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Labelled>
        <ComboFilter
          label="Colour name"
          listId="mis-colours"
          options={lookups.colours.map((c) => c.label)}
          value={colourLabel}
          onApply={(v) => update({ colour: v ? (lookups.colours.find((c) => c.label === v)?.id ?? null) : null })}
          wide
        />
        {active && (
          <button type="button" className="btn-ghost btn-sm mb-0.5" onClick={() => update(Object.fromEntries(MIS_FILTER_KEYS.map((k) => [k, null])))}>
            <X className="h-3.5 w-3.5" /> Reset filters
          </button>
        )}
      </div>
      <p className="mt-2.5 border-t border-gray-100 pt-2 text-xs text-gray-600">
        <span className="font-medium text-gray-800">Showing</span> {description.join(" · ")}
      </p>
    </section>
  );
}

function Labelled({ label, children, icon }: { label: string; children: React.ReactNode; icon?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        {icon && <CalendarRange className="h-3 w-3" />}
        {label}
      </span>
      {children}
    </label>
  );
}

/**
 * Text box with suggestions. A value is applied only when it is one of the
 * known names (case-insensitive), so a filter never silently matches nothing.
 */
function ComboFilter({ label, listId, options, value, onApply, wide }: { label: string; listId: string; options: string[]; value: string; onApply: (v: string | null) => void; wide?: boolean }) {
  const [text, setText] = useState(value);
  const [error, setError] = useState(false);
  useEffect(() => {
    setText(value);
    setError(false);
  }, [value]);
  const match = (t: string) => options.find((o) => o.toLowerCase() === t.trim().toLowerCase());
  const commit = (t: string) => {
    if (!t.trim()) {
      setError(false);
      if (value) onApply(null);
      return;
    }
    const m = match(t);
    if (m) {
      setError(false);
      setText(m);
      if (m !== value) onApply(m);
    } else setError(true);
  };
  return (
    <Labelled label={label}>
      <div className="relative">
        <input
          className={cn("input pr-7", wide ? "w-64" : "w-48", error && "border-red-400 ring-1 ring-red-200")}
          list={listId}
          value={text}
          placeholder={`All ${label.toLowerCase().replace(" name", "")}s`}
          autoComplete="off"
          aria-invalid={error}
          title={error ? `No ${label.toLowerCase()} called “${text}”. Pick one from the list.` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(false);
            // Picking from the suggestions applies straight away.
            if (match(e.target.value)) commit(e.target.value);
          }}
          onBlur={() => commit(text)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(text);
            } else if (e.key === "Escape") {
              setText(value);
              setError(false);
            }
          }}
        />
        {text && (
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setText("");
              setError(false);
              if (value) onApply(null);
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        {error && <p className="absolute left-0 top-full mt-0.5 whitespace-nowrap text-[11px] text-red-600">Not found — pick from the list</p>}
      </div>
    </Labelled>
  );
}

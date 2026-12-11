"use client";

// One filter row above everything it scopes (KPIs, charts, report tables and
// exports). Filters live in the URL, so a view can be refreshed, bookmarked or
// shared, and moving between MIS pages keeps them. Changes are collected and
// applied together with Apply Filters (or Enter); Clear Filters removes them all.

import { useEffect, useState } from "react";
import { CalendarRange, X } from "lucide-react";
import { FilterButtons, UNAPPLIED, useQueryUpdater } from "@/components/ui/ListControls";
import { DEFAULT_PERIOD, MIS_FILTER_KEYS, PERIODS, type PeriodKey } from "@/lib/domain/mis";
import { cn } from "@/lib/utils";

type Lookups = { customers: string[]; salespersons: string[]; series: { id: string; name: string }[]; colours: { id: string; label: string }[] };
type Draft = { period: PeriodKey; from: string; to: string; salesperson: string; customer: string; series: string; colour: string };
type NameField = "salesperson" | "customer" | "colour";

export function MisFilterBar({ lookups, range, description }: { lookups: Lookups; range: { from: string | null; to: string | null }; description: string[] }) {
  const { update, sp, pending } = useQueryUpdater();
  const colourLabelOf = (id: string | null) => lookups.colours.find((c) => c.id === id)?.label ?? "";
  const applied: Draft = {
    period: (sp.get("period") as PeriodKey | null) ?? DEFAULT_PERIOD,
    from: sp.get("from") ?? "",
    to: sp.get("to") ?? "",
    salesperson: sp.get("salesperson") ?? "",
    customer: sp.get("customer") ?? "",
    series: sp.get("series") ?? "",
    colour: colourLabelOf(sp.get("colour")),
  };
  const appliedKey = JSON.stringify(applied);
  const [draft, setDraft] = useState<Draft>(applied);
  const [invalid, setInvalid] = useState<NameField[]>([]);
  // The URL changed (applied, cleared, a chart click, back button): show what is applied now.
  useEffect(() => {
    setDraft(JSON.parse(appliedKey) as Draft);
    setInvalid([]);
  }, [appliedKey]);

  const set = (p: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setInvalid((xs) => xs.filter((k) => !(k in p)));
  };
  const custom = draft.period === "custom";
  const changed = (k: keyof Draft) => (k === "from" || k === "to" ? custom || applied.period === "custom" : true) && draft[k].trim() !== applied[k];
  const dirty = (Object.keys(draft) as (keyof Draft)[]).some(changed);
  const active = MIS_FILTER_KEYS.filter((k) => k !== "period" && k !== "from" && k !== "to" && sp.get(k)).length + (applied.period !== DEFAULT_PERIOD ? 1 : 0);

  // A name filter must be one of the known names (any case), so a filter never silently matches nothing.
  const options: Record<NameField, string[]> = { salesperson: lookups.salespersons, customer: lookups.customers, colour: lookups.colours.map((c) => c.label) };
  const resolve = (k: NameField) => (draft[k].trim() ? options[k].find((o) => o.toLowerCase() === draft[k].trim().toLowerCase()) : "");

  const apply = () => {
    const bad = (["salesperson", "customer", "colour"] as NameField[]).filter((k) => resolve(k) === undefined);
    if (bad.length) {
      setInvalid(bad);
      return;
    }
    const colour = resolve("colour");
    update({
      period: draft.period === DEFAULT_PERIOD ? null : draft.period,
      from: custom ? draft.from || null : null,
      to: custom ? draft.to || null : null,
      salesperson: resolve("salesperson") || null,
      customer: resolve("customer") || null,
      series: draft.series || null,
      colour: colour ? (lookups.colours.find((c) => c.label === colour)?.id ?? null) : null,
    });
  };
  const clear = () => update(Object.fromEntries(MIS_FILTER_KEYS.map((k) => [k, null])));

  return (
    <section className={cn("card p-3 transition-opacity", pending && "opacity-60")} aria-label="Filters">
      <form
        className="flex flex-wrap items-end gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <Labelled label="Period" icon>
          <select
            className={cn("input w-auto min-w-[10rem]", changed("period") && UNAPPLIED)}
            value={draft.period}
            onChange={(e) => {
              const p = e.target.value as PeriodKey;
              // Custom starts from the range currently shown, so the dates are never blank.
              if (p === "custom") set({ period: p, from: draft.from || range.from || "", to: draft.to || range.to || "" });
              else set({ period: p });
            }}
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </Labelled>
        {custom && (
          <>
            <Labelled label="From">
              <input type="date" className={cn("input w-auto", changed("from") && UNAPPLIED)} value={draft.from} max={draft.to || undefined} onChange={(e) => set({ from: e.target.value })} />
            </Labelled>
            <Labelled label="To">
              <input type="date" className={cn("input w-auto", changed("to") && UNAPPLIED)} value={draft.to} min={draft.from || undefined} onChange={(e) => set({ to: e.target.value })} />
            </Labelled>
          </>
        )}
        <NameFilter label="Requested By" placeholder="Anyone" noun="name" listId="mis-salespersons" options={lookups.salespersons} value={draft.salesperson} onChange={(v) => set({ salesperson: v })} changed={changed("salesperson")} invalid={invalid.includes("salesperson")} />
        <NameFilter label="Customer" listId="mis-customers" options={lookups.customers} value={draft.customer} onChange={(v) => set({ customer: v })} changed={changed("customer")} invalid={invalid.includes("customer")} wide />
        <Labelled label="Series">
          <select className={cn("input w-auto min-w-[8rem]", changed("series") && UNAPPLIED)} value={draft.series} onChange={(e) => set({ series: e.target.value })}>
            <option value="">All series</option>
            {lookups.series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Labelled>
        <NameFilter label="Colour name" listId="mis-colours" options={options.colour} value={draft.colour} onChange={(v) => set({ colour: v })} changed={changed("colour")} invalid={invalid.includes("colour")} wide />
        <div className="mb-0.5">
          <FilterButtons dirty={dirty} active={active} canClear={active > 0 || dirty} pending={pending} onClear={clear} />
        </div>
      </form>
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

/** Text box with suggestions. Checked on Apply: it must be one of the known names (any case). */
function NameFilter({
  label,
  listId,
  options,
  value,
  onChange,
  changed,
  invalid,
  wide,
  placeholder,
  noun,
}: {
  label: string;
  /** Defaults to "All <label>s". */
  placeholder?: string;
  /** What one entry is called in the not-found message; defaults to the label. */
  noun?: string;
  listId: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  changed: boolean;
  invalid: boolean;
  wide?: boolean;
}) {
  return (
    <Labelled label={label}>
      <div className="relative">
        <input
          className={cn("input pr-7", wide ? "w-64" : "w-48", changed && UNAPPLIED, invalid && "border-red-400 ring-1 ring-red-200")}
          list={listId}
          value={value}
          placeholder={placeholder ?? `All ${label.toLowerCase().replace(" name", "")}s`}
          autoComplete="off"
          aria-invalid={invalid}
          title={invalid ? `No ${noun ?? label.toLowerCase()} “${value}” in ${label}. Pick one from the list.` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {value && (
          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700" aria-label={`Clear ${label}`} onClick={() => onChange("")}>
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        {invalid && <p className="absolute left-0 top-full mt-0.5 whitespace-nowrap text-[11px] text-red-600">Not found — pick from the list</p>}
      </div>
    </Labelled>
  );
}

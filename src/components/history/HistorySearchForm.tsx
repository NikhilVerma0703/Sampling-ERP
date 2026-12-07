"use client";

// Search form for Request History. Customer and salesperson are independent
// partial, case-insensitive searches with suggestions from every name ever
// recorded. The filters live in the URL, so a search can be bookmarked or
// shared and the browser's back button works.

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { UserRound, Users } from "lucide-react";
import { FilterButtons, UNAPPLIED } from "@/components/ui/ListControls";
import { REQUEST_STATUSES, REQUEST_STATUS_LABEL, TRANSPORT_MODES, TRANSPORT_MODE_LABEL } from "@/lib/domain/constants";
import type { HistoryParams } from "@/lib/server/history";
import { cn } from "@/lib/utils";

type Name = { name: string; requests: number };

export function HistorySearchForm({ initial, customers, salespersons }: { initial: HistoryParams; customers: Name[]; salespersons: Name[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const applied = {
    customer: initial.customer ?? "",
    salesperson: initial.salesperson ?? "",
    from: initial.from ?? "",
    to: initial.to ?? "",
    status: initial.status ?? "",
    transport: initial.transport ?? "",
  };
  const appliedKey = JSON.stringify(applied);
  const [v, setV] = useState(applied);
  // The URL changed (applied, cleared, back button): show what is applied now.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setV(JSON.parse(appliedKey)), [appliedKey]);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const changed = (k: keyof typeof v) => v[k].trim() !== applied[k];
  const dirty = (Object.keys(v) as (keyof typeof v)[]).some(changed);
  const active = Object.values(applied).filter(Boolean).length;

  const go = (values: typeof v) => {
    const qs = new URLSearchParams(Object.entries(values).filter(([, x]) => x.trim() !== "")).toString();
    start(() => router.push(qs ? `/history?${qs}` : "/history"));
  };
  const clear = () => {
    const empty = { customer: "", salesperson: "", from: "", to: "", status: "", transport: "" };
    setV(empty);
    go(empty);
  };

  return (
    <form
      className="card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        go(v);
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
            <Users className="h-3.5 w-3.5" /> Customer name
          </span>
          <input
            className={cn("input", changed("customer") && UNAPPLIED)}
            list="history-customers"
            placeholder="Full or partial name, e.g. acme"
            value={v.customer}
            onChange={(e) => set({ customer: e.target.value })}
            autoComplete="off"
          />
          <datalist id="history-customers">
            {customers.map((c) => (
              <option key={c.name} value={c.name} label={`${c.requests} request${c.requests === 1 ? "" : "s"}`} />
            ))}
          </datalist>
        </label>
        <label className="block">
          <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
            <UserRound className="h-3.5 w-3.5" /> Salesperson name
          </span>
          <input
            className={cn("input", changed("salesperson") && UNAPPLIED)}
            list="history-salespersons"
            placeholder="Full or partial name, e.g. ravi"
            value={v.salesperson}
            onChange={(e) => set({ salesperson: e.target.value })}
            autoComplete="off"
          />
          <datalist id="history-salespersons">
            {salespersons.map((s) => (
              <option key={s.name} value={s.name} label={`${s.requests} request${s.requests === 1 ? "" : "s"}`} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-xs text-gray-500">Request date from</span>
          <input type="date" className={cn("input w-auto", changed("from") && UNAPPLIED)} value={v.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-gray-500">to</span>
          <input type="date" className={cn("input w-auto", changed("to") && UNAPPLIED)} value={v.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-gray-500">Live status</span>
          <select className={cn("input w-auto", changed("status") && UNAPPLIED)} value={v.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="NONE">Not set</option>
            {REQUEST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {REQUEST_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-gray-500">Mode of transport</span>
          <select className={cn("input w-auto", changed("transport") && UNAPPLIED)} value={v.transport} onChange={(e) => set({ transport: e.target.value })}>
            <option value="">Any transport</option>
            {TRANSPORT_MODES.map((t) => (
              <option key={t} value={t}>
                {TRANSPORT_MODE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto">
          <FilterButtons dirty={dirty} active={active} canClear={active > 0 || dirty} pending={pending} onClear={clear} />
        </div>
      </div>
    </form>
  );
}

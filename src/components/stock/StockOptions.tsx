"use client";

// Stock options for one requested colour line: the exact specification the
// salesperson asked for and every other specification of the SAME colour that
// is in stock. Information only — nothing is substituted or deducted here.

import { AlertTriangle, ChevronDown, ChevronRight, Info, PackageX } from "lucide-react";
import { AvailabilityBadge, Badge } from "@/components/ui/basics";
import type { SpecField, StockAnalysis, StockOption } from "@/lib/domain/stock-options";
import { cn } from "@/lib/utils";

const n = (x: number) => x.toLocaleString("en-IN");

export type StockRequirement = {
  colourName: string;
  seriesName: string;
  colourCode: string | null;
  size: string;
  thickness: string;
  finish: string;
  requested: number;
  issued?: number;
};

/** Compact one-line status + toggle, shown on every request line. */
export function StockChip({ analysis, open, onToggle, loading }: { analysis: StockAnalysis; open: boolean; onToggle: () => void; loading?: boolean }) {
  const a = analysis;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-1 py-0.5 text-left text-xs hover:bg-gray-100"
    >
      {open ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}
      <AvailabilityBadge state={a.state} />
      {a.state !== "ISSUED" && (
        <span className="tabular-nums text-gray-600">
          {n(a.available)} in stock for {n(a.outstanding)} requested{a.shortage > 0 && <span className="font-semibold text-red-600"> · short {n(a.shortage)}</span>}
        </span>
      )}
      <span className={cn("font-medium", a.alternatives.length ? "text-brand" : "text-gray-400")}>
        {loading
          ? "checking stock…"
          : !a.colourHasStock
            ? "no stock of this colour"
            : a.alternatives.length
              ? `${a.alternatives.length} other spec${a.alternatives.length === 1 ? "" : "s"} in stock`
              : "no other specs in stock"}
      </span>
    </button>
  );
}

/** Full breakdown: requirement, exact availability, shortage, every alternative of the same colour. */
export function StockOptionsPanel({
  req,
  analysis: a,
  fileDemand,
  className,
}: {
  req: StockRequirement;
  analysis: StockAnalysis;
  /** Same exact combination requested on several rows of the uploaded file. */
  fileDemand?: { qty: number; rows: number };
  className?: string;
}) {
  const label = `${req.colourName} · ${req.seriesName}${req.colourCode ? ` ${req.colourCode}` : ""}`;
  const requestedRow: StockOption = a.exact ?? {
    stockItemId: "requested",
    colourId: "",
    size: { value: req.size, key: "" },
    thickness: { value: req.thickness, key: "" },
    finish: { value: req.finish, key: "" },
    quantity: 0,
    openDemand: 0,
    differs: [],
  };
  return (
    <div className={cn("rounded-lg border border-gray-200 bg-gray-50/70 p-3 text-sm", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Salesperson requirement</div>
          <div className="font-medium text-gray-900">
            {label} — {n(req.requested)} pcs of {req.size} · {req.thickness} · {req.finish}
          </div>
        </div>
        <AvailabilityBadge state={a.state} />
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Fig label="Exact spec in stock" value={n(a.exact?.quantity ?? 0)} tone={a.exact ? "green" : "red"} />
        <Fig label={req.issued ? "Still to issue" : "Requested"} value={n(a.outstanding)} />
        <Fig label="Shortage" value={n(a.shortage)} tone={a.shortage > 0 ? "red" : "muted"} />
        <Fig label="This colour, all specs" value={`${n(a.colourTotal)} pcs`} hint={`${a.alternatives.length + (a.exact ? 1 : 0)} spec(s)`} />
      </dl>

      {fileDemand && fileDemand.rows > 1 && fileDemand.qty > (a.exact?.quantity ?? 0) && (
        <Note tone="amber" icon={<AlertTriangle className="h-3.5 w-3.5" />}>
          This file asks for {n(fileDemand.qty)} pcs of this exact specification across {fileDemand.rows} rows; stock covers {n(a.exact?.quantity ?? 0)}.
        </Note>
      )}
      {a.exact && a.exact.openDemand > 0 && (
        <Note tone="gray" icon={<Info className="h-3.5 w-3.5" />}>
          {n(a.exact.openDemand)} pcs of this specification are also on other open requests.
        </Note>
      )}

      {!a.colourHasStock ? (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
          <PackageX className="h-4 w-4 shrink-0" />
          No stock of {req.colourName} in any size, thickness or finish.
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border border-gray-200 bg-white">
          <table className="min-w-full text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-2.5 py-1.5 text-left font-semibold">Match</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Colour</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Size</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Thickness</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Finish</th>
                <th className="px-2.5 py-1.5 text-right font-semibold">Available stock</th>
                <th className="px-2.5 py-1.5 text-right font-semibold" title="Un-issued pieces of the same specification on other open (not set / Pending / Other) requests">
                  On other open requests
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <OptionRow o={requestedRow} colour={req.colourName} exact missing={!a.exact} />
              {a.alternatives.map((o) => (
                <OptionRow key={o.stockItemId} o={o} colour={req.colourName} />
              ))}
            </tbody>
          </table>
          {a.alternatives.length === 0 && <div className="border-t border-gray-100 px-2.5 py-1.5 text-xs text-gray-500">No other specification of this colour is in stock.</div>}
        </div>
      )}
      <p className="mt-2 text-[11px] text-gray-400">
        For information only: alternatives are never substituted automatically and nothing is deducted. Stock moves only when you record a dispatch.
      </p>
    </div>
  );
}

function OptionRow({ o, colour, exact, missing }: { o: StockOption; colour: string; exact?: boolean; missing?: boolean }) {
  const d = (f: SpecField) => (o.differs.includes(f) ? "bg-amber-50 font-semibold text-amber-800" : "");
  return (
    <tr className={exact ? (missing ? "bg-red-50/60" : "bg-emerald-50/60") : ""}>
      <td className="px-2.5 py-1.5">{exact ? <Badge tone={missing ? "red" : "green"}>Requested spec</Badge> : <Badge tone="gray">Alternative</Badge>}</td>
      <td className="px-2.5 py-1.5 text-gray-700">{colour}</td>
      <td className={cn("px-2.5 py-1.5", d("size"))}>{o.size.value}</td>
      <td className={cn("px-2.5 py-1.5", d("thickness"))}>{o.thickness.value}</td>
      <td className={cn("px-2.5 py-1.5", d("finish"))}>{o.finish.value}</td>
      <td className={cn("px-2.5 py-1.5 text-right tabular-nums font-semibold", missing ? "text-red-600" : "text-gray-900")}>{missing ? "0 — not in stock" : n(o.quantity)}</td>
      <td className="px-2.5 py-1.5 text-right tabular-nums text-gray-500">{o.openDemand ? n(o.openDemand) : "—"}</td>
    </tr>
  );
}

function Fig({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "green" | "red" | "muted" }) {
  return (
    <div className="rounded-md bg-white px-2.5 py-1.5 ring-1 ring-gray-200">
      <dt className="text-[11px] text-gray-500">{label}</dt>
      <dd className={cn("text-base font-semibold tabular-nums", tone === "green" ? "text-emerald-700" : tone === "red" ? "text-red-600" : tone === "muted" ? "text-gray-400" : "text-gray-900")}>
        {value}
        {hint && <span className="ml-1 text-[11px] font-normal text-gray-400">{hint}</span>}
      </dd>
    </div>
  );
}

function Note({ tone, icon, children }: { tone: "amber" | "gray"; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("mt-2 flex items-start gap-1.5 text-xs", tone === "amber" ? "text-amber-800" : "text-gray-600")}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </div>
  );
}

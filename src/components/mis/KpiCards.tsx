// The five MIS KPIs. Four are quantities (pieces), one a rate; request counts
// appear only in the captions, never mixed into a quantity.

import { formatPct } from "@/lib/domain/mis";
import { cn } from "@/lib/utils";

type Totals = { requests: number; lines: number; requested: number; issued: number; pending: number; closedUnissued: number; fulfilment: number | null };
type Stock = { pieces: number; specs: number; openDemand: number };

const n = (x: number) => x.toLocaleString("en-IN");
const pcs = (x: number) => `${n(x)} pc${x === 1 ? "" : "s"}`;

export function KpiCards({ totals: t, stock }: { totals: Totals; stock: Stock }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
      <Kpi label="Total Sample Items Requested" value={n(t.requested)} unit="pcs" caption={`${n(t.requests)} request${t.requests === 1 ? "" : "s"} · ${n(t.lines)} colour line${t.lines === 1 ? "" : "s"}`} />
      <Kpi label="Total Sample Items Issued" value={n(t.issued)} unit="pcs" caption="Issued (dispatched) against these requests" />
      <Kpi
        label="Total Sample Items Pending"
        value={n(t.pending)}
        unit="pcs"
        tone={t.pending > 0 ? "amber" : undefined}
        caption={t.closedUnissued > 0 ? `Still to issue on open requests · ${pcs(t.closedUnissued)} closed without issue` : "Still to issue on open (not set / Pending / Other) requests"}
      />
      <Kpi
        label="Total Available Sample Stock"
        value={n(stock.pieces)}
        unit="pcs"
        caption={`On hand now in ${n(stock.specs)} specification${stock.specs === 1 ? "" : "s"} · ${pcs(stock.openDemand)} on open requests`}
        note="Current stock: date, customer and Requested By filters don't apply"
      />
      <Kpi
        label="Request Fulfilment Rate"
        value={t.fulfilment == null ? "—" : formatPct(t.fulfilment)}
        caption={t.fulfilment == null ? "No pieces requested in this view" : `${n(t.issued)} of ${pcs(t.requested)} requested were issued`}
        meter={t.fulfilment}
      />
    </div>
  );
}

function Kpi({ label, value, unit, caption, note, tone, meter }: { label: string; value: string; unit?: string; caption: string; note?: string; tone?: "amber"; meter?: number | null }) {
  return (
    <div className="card flex flex-col p-4" title={note}>
      <div className="text-xs font-medium text-gray-500">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={cn("text-3xl font-semibold tracking-tight", tone === "amber" ? "text-amber-700" : "text-gray-900")}>{value}</span>
        {unit && value !== "—" && <span className="text-sm text-gray-500">{unit}</span>}
      </div>
      {meter != null && (
        <div className="mt-2 h-1.5 rounded-full bg-brand-100" role="meter" aria-valuenow={meter} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
          <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.min(100, meter)}%` }} />
        </div>
      )}
      <div className="mt-auto pt-2 text-xs text-gray-500">{caption}</div>
      {note && <div className="mt-0.5 text-[11px] text-gray-400">{note}</div>}
    </div>
  );
}

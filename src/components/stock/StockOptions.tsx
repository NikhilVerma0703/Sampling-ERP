"use client";

// Stock options for one requested colour line: the exact specification the
// salesperson asked for and every other specification of the SAME colour that
// is in stock. Information only — nothing is substituted or deducted here.

import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Info, Layers, PackageX } from "lucide-react";
import { Badge } from "@/components/ui/basics";
import { VERDICT_LABEL, type SpecField, type StockAnalysis, type StockOption, type StockVerdict } from "@/lib/domain/stock-options";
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

const VERDICT_TONE: Record<StockVerdict, "green" | "amber" | "red" | "blue"> = {
  AVAILABLE: "green",
  PARTIAL: "amber",
  NOT_AVAILABLE: "red",
  NO_STOCK: "red",
  ISSUED: "blue",
};

/** Available · Partially available · Not Available · No Stock Available · Issued. */
export function StockVerdictBadge({ verdict, className }: { verdict: StockVerdict; className?: string }) {
  const dot = { AVAILABLE: "bg-emerald-500", PARTIAL: "bg-amber-500", NOT_AVAILABLE: "bg-red-500", NO_STOCK: "", ISSUED: "bg-sky-500" }[verdict];
  return (
    <Badge tone={VERDICT_TONE[verdict]} className={cn("whitespace-nowrap", verdict === "NO_STOCK" && "font-semibold", className)}>
      {verdict === "NO_STOCK" ? <PackageX className="h-3 w-3" /> : <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />}
      {VERDICT_LABEL[verdict]}
    </Badge>
  );
}

/** The highlighted, clickable hint shown when the exact spec is short but the same colour is in stock in other specs. */
export function AlternativesLink({ open, onClick, count, className }: { open: boolean; onClick: () => void; count: number; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      title={`${count} other specification${count === 1 ? "" : "s"} of this colour in stock. Click to ${open ? "hide" : "see"} them.`}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-inset ring-amber-300 transition hover:bg-amber-100",
        className,
      )}
    >
      <Layers className="h-3 w-3" />
      Alternative Samples Available for This
      {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
    </button>
  );
}

/** "22 in stock" / "9 of 12 in stock · short 3": the exact specification against what is still to issue. */
export function stockQtyText(a: StockAnalysis): string | null {
  if (a.verdict === "ISSUED") return null;
  if (a.verdict === "AVAILABLE") return `${n(a.available)} in stock`;
  return `${n(a.available)} of ${n(a.outstanding)} in stock · short ${n(a.shortage)}`;
}

/** A request line's stock: verdict, exact quantity, and the alternatives hint when it applies. */
export function LineStockStatus({ analysis: a, open, onToggle }: { analysis: StockAnalysis; open: boolean; onToggle: () => void }) {
  const qty = stockQtyText(a);
  return (
    <div className="flex flex-col items-start gap-1">
      <StockVerdictBadge verdict={a.verdict} />
      {qty && <span className={cn("whitespace-nowrap text-[11px] tabular-nums", a.shortage > 0 ? "font-medium text-red-600" : "text-gray-500")}>{qty}</span>}
      {a.showAlternatives && <AlternativesLink open={open} onClick={onToggle} count={a.alternatives.length} />}
    </div>
  );
}

/** Compact one-line status + toggle, shown on every row of the upload preview. */
export function StockChip({ analysis, open, onToggle, loading }: { analysis: StockAnalysis; open: boolean; onToggle: () => void; loading?: boolean }) {
  const a = analysis;
  return (
    <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <StockVerdictBadge verdict={a.verdict} />
      {a.state !== "ISSUED" && (
        <span className="tabular-nums text-gray-600">
          {n(a.available)} in stock for {n(a.outstanding)} requested{a.shortage > 0 && <span className="font-semibold text-red-600"> · short {n(a.shortage)}</span>}
        </span>
      )}
      {loading ? (
        <span className="text-gray-400">checking stock…</span>
      ) : a.showAlternatives ? (
        <AlternativesLink open={open} onClick={onToggle} count={a.alternatives.length} />
      ) : (
        <button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-gray-500 hover:bg-gray-100 hover:text-gray-700">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          Stock details
        </button>
      )}
    </div>
  );
}

/** Full breakdown: requirement, exact availability, shortage, every alternative of the same colour. */
export function StockOptionsPanel({
  req,
  analysis: a,
  fileDemand,
  hideOpenDemand,
  className,
}: {
  req: StockRequirement;
  analysis: StockAnalysis;
  /** Same exact combination requested on several rows of the uploaded file. */
  fileDemand?: { qty: number; rows: number };
  /** Leave out "On other open requests" (when it can't exclude this request's own lines). */
  hideOpenDemand?: boolean;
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
        <StockVerdictBadge verdict={a.verdict} />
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
      {!hideOpenDemand && a.exact && a.exact.openDemand > 0 && (
        <Note tone="gray" icon={<Info className="h-3.5 w-3.5" />}>
          {n(a.exact.openDemand)} pcs of this specification are also on other open requests.
        </Note>
      )}

      {!a.colourHasStock ? (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
          <PackageX className="h-4 w-4 shrink-0" />
          No Stock Available: no stock of {req.colourName} in any size, thickness or finish.
        </div>
      ) : (
        <>
        {a.showAlternatives && (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-bold text-amber-800">
            <Layers className="h-3.5 w-3.5" />
            Alternative samples of {req.colourName} in stock: {a.alternatives.length} specification{a.alternatives.length === 1 ? "" : "s"}, {n(a.alternatives.reduce((s, o) => s + o.quantity, 0))} pcs
          </div>
        )}
        <div className={cn("overflow-x-auto rounded-md border border-gray-200 bg-white", a.showAlternatives ? "mt-1.5" : "mt-3")}>
          <table className="min-w-full text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-2.5 py-1.5 text-left font-semibold">Match</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Colour</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Size</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Thickness</th>
                <th className="px-2.5 py-1.5 text-left font-semibold">Finish</th>
                <th className="px-2.5 py-1.5 text-right font-semibold">Available stock</th>
                {!hideOpenDemand && (
                  <th className="px-2.5 py-1.5 text-right font-semibold" title="Un-issued pieces of the same specification on other open (not set / Pending / Other) requests">
                    On other open requests
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <OptionRow o={requestedRow} colour={req.colourName} exact missing={!a.exact} demand={!hideOpenDemand} />
              {a.alternatives.map((o) => (
                <OptionRow key={o.stockItemId} o={o} colour={req.colourName} demand={!hideOpenDemand} />
              ))}
            </tbody>
          </table>
          {a.alternatives.length === 0 && <div className="border-t border-gray-100 px-2.5 py-1.5 text-xs text-gray-500">No other specification of this colour is in stock.</div>}
        </div>
        </>
      )}
      <p className="mt-2 text-[11px] text-gray-400">
        For information only: alternatives are never substituted automatically and nothing is deducted. Stock moves only when you record a dispatch.
      </p>
    </div>
  );
}

function OptionRow({ o, colour, exact, missing, demand = true }: { o: StockOption; colour: string; exact?: boolean; missing?: boolean; demand?: boolean }) {
  const d = (f: SpecField) => (o.differs.includes(f) ? "bg-amber-50 font-semibold text-amber-800" : "");
  return (
    <tr className={exact ? (missing ? "bg-red-50/60" : "bg-emerald-50/60") : ""}>
      <td className="px-2.5 py-1.5">{exact ? <Badge tone={missing ? "red" : "green"}>Requested spec</Badge> : <Badge tone="gray">Alternative</Badge>}</td>
      <td className="px-2.5 py-1.5 text-gray-700">{colour}</td>
      <td className={cn("px-2.5 py-1.5", d("size"))}>{o.size.value}</td>
      <td className={cn("px-2.5 py-1.5", d("thickness"))}>{o.thickness.value}</td>
      <td className={cn("px-2.5 py-1.5", d("finish"))}>{o.finish.value}</td>
      <td className={cn("px-2.5 py-1.5 text-right tabular-nums font-semibold", missing ? "text-red-600" : "text-gray-900")}>{missing ? "0 — not in stock" : n(o.quantity)}</td>
      {demand && <td className="px-2.5 py-1.5 text-right tabular-nums text-gray-500">{o.openDemand ? n(o.openDemand) : "—"}</td>}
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

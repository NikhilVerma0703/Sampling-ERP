"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { LineStockStatus, StockOptionsPanel } from "@/components/stock/StockOptions";
import { AvailabilityBadge } from "@/components/ui/basics";
import { analyseStock, type StockAnalysis, type StockLine } from "@/lib/domain/stock-options";
import type { RequestItemView } from "@/lib/server/requests";
import { cn } from "@/lib/utils";

type Item = RequestItemView & { otherDemand?: number; otherRequests?: number };

/**
 * Colour lines of one request with requested / issued / remaining / available /
 * shortage. With `stockLines` (live stock of the request's colours), each line
 * says Available / Partially available / Not Available / No Stock Available,
 * and a line the exact spec can't cover shows "Alternative Samples Available
 * for This" when the same colour is in stock in other specs: clicking it lists
 * them with their quantities. Nothing is substituted or deducted.
 */
export function ItemsAvailabilityTable({
  items,
  actions,
  stockLines,
  numberPrefix,
  hideOpenDemand,
}: {
  items: Item[];
  /** The request's row number, so lines read 3.1, 3.2 … under request 3. */
  numberPrefix?: string;
  actions?: (item: RequestItemView) => React.ReactNode;
  stockLines?: StockLine[];
  /** Leave out "On other open requests" in the stock panel (the list can't exclude each request's own lines). */
  hideOpenDemand?: boolean;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const analyses = useMemo(() => {
    const map = new Map<string, StockAnalysis>();
    if (!stockLines) return map;
    for (const i of items) {
      map.set(
        i.id,
        analyseStock(
          {
            colourId: i.colourId,
            size: { value: i.size, key: i.sizeKey },
            thickness: { value: i.thickness, key: i.thicknessKey },
            finish: { value: i.finish, key: i.finishKey },
            quantity: i.availability.requested,
            issued: i.availability.issued,
          },
          stockLines,
        ),
      );
    }
    return map;
  }, [items, stockLines]);
  const showDemand = items.some((i) => i.otherDemand);
  const cols = 12 + (showDemand ? 1 : 0) + (actions ? 1 : 0);
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
      {stockLines && (
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-1.5 text-xs text-gray-500">
          <span>Live stock. Click a line number to see every size, thickness and finish of that colour in stock.</span>
          <button type="button" className="text-brand hover:underline" onClick={() => setOpen(open.size >= items.length ? new Set() : new Set(items.map((i) => i.id)))}>
            {open.size >= items.length ? "Collapse all" : "Show all stock options"}
          </button>
        </div>
      )}
      <table className="table-grid min-w-full text-sm">
        <thead>
          <tr>
            <th className="th w-14">No.</th>
            <th className="th">Colour Name</th>
            <th className="th">Series · Code</th>
            <th className="th">Size</th>
            <th className="th">Thickness</th>
            <th className="th">Finish</th>
            <th className="th text-right">Requested</th>
            <th className="th text-right">Issued</th>
            <th className="th text-right">Remaining</th>
            <th className="th text-right" title="Live stock of the exact combination">
              Available
            </th>
            <th className="th text-right">Shortage</th>
            <th className="th">Availability</th>
            {showDemand && <th className="th">Also needed by</th>}
            {actions && <th className="th" />}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const a = i.availability;
            const st = analyses.get(i.id);
            const isOpen = open.has(i.id);
            return (
              <Fragment key={i.id}>
                <tr className={cn(isOpen && "bg-gray-50/60")}>
                  <td className="td text-xs text-gray-400">
                    {st ? (
                      <button type="button" onClick={() => toggle(i.id)} className="inline-flex items-center gap-0.5 rounded p-0.5 hover:bg-gray-100" aria-expanded={isOpen} title="Stock options for this colour">
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        {numberPrefix ? `${numberPrefix}.${i.lineNo}` : i.lineNo}
                      </button>
                    ) : (
                      <span className="tabular-nums">{numberPrefix ? `${numberPrefix}.${i.lineNo}` : i.lineNo}</span>
                    )}
                  </td>
                  <td className="td font-medium">
                    {i.colourName}
                    {i.recordedAs && <div className="text-[11px] font-normal text-amber-700">Recorded as {i.recordedAs}</div>}
                    {i.remarks && <div className="text-xs font-normal text-gray-500">{i.remarks}</div>}
                    {i.sourceRow && <div className="text-[11px] font-normal text-gray-400">Sheet row {i.sourceRow}</div>}
                  </td>
                  <td className="td text-xs text-gray-500">
                    {i.seriesName}
                    {i.colourCode ? ` · ${i.colourCode}` : ""}
                  </td>
                  <td className="td">{i.size}</td>
                  <td className="td">{i.thickness}</td>
                  <td className="td">{i.finish}</td>
                  <td className="td num font-medium">{a.requested.toLocaleString("en-IN")}</td>
                  <td className="td num">{a.issued ? a.issued.toLocaleString("en-IN") : <span className="text-gray-300">0</span>}</td>
                  <td className={cn("td num", a.outstanding ? "" : "text-gray-300")}>{a.outstanding.toLocaleString("en-IN")}</td>
                  <td className="td num">
                    {a.available.toLocaleString("en-IN")}
                    {i.stockAtEntry !== null && <div className="text-[10px] text-gray-400" title="Stock of this exact combination when the line was recorded">{i.stockAtEntry} at entry</div>}
                  </td>
                  <td className={cn("td num", a.shortage > 0 ? "font-semibold text-red-600" : "text-gray-300")}>{a.shortage.toLocaleString("en-IN")}</td>
                  <td className="td">{st ? <LineStockStatus analysis={st} open={isOpen} onToggle={() => toggle(i.id)} /> : <AvailabilityBadge state={a.state} />}</td>
                  {showDemand && <td className="td text-xs text-gray-500">{i.otherDemand ? `${i.otherDemand} pcs on ${i.otherRequests} other open request(s)` : ""}</td>}
                  {actions && <td className="td whitespace-nowrap text-right">{actions(i)}</td>}
                </tr>
                {st && isOpen && (
                  <tr>
                    <td colSpan={cols} className="bg-gray-50/60 px-3 pb-3 pt-0">
                      <StockOptionsPanel
                        analysis={st}
                        hideOpenDemand={hideOpenDemand}
                        req={{
                          colourName: i.colourName,
                          seriesName: i.seriesName,
                          colourCode: i.colourCode,
                          size: i.size,
                          thickness: i.thickness,
                          finish: i.finish,
                          requested: a.requested,
                          issued: a.issued,
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

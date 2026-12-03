import { AvailabilityBadge } from "@/components/ui/basics";
import type { RequestItemView } from "@/lib/server/requests";
import { cn } from "@/lib/utils";

/** Colour lines of one request with requested / issued / available / shortage. Read-only. */
export function ItemsAvailabilityTable({ items, actions }: { items: (RequestItemView & { otherDemand?: number; otherRequests?: number })[]; actions?: (item: RequestItemView) => React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="min-w-full divide-y divide-gray-100 text-sm">
        <thead>
          <tr>
            <th className="th">#</th>
            <th className="th">Colour Name</th>
            <th className="th">Series · Code</th>
            <th className="th">Size</th>
            <th className="th">Thickness</th>
            <th className="th">Finish</th>
            <th className="th text-right">Requested</th>
            <th className="th text-right">Issued</th>
            <th className="th text-right">Available</th>
            <th className="th text-right">Shortage</th>
            <th className="th">Availability</th>
            {items.some((i) => i.otherDemand) && <th className="th">Also needed by</th>}
            {actions && <th className="th" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {items.map((i) => {
            const a = i.availability;
            return (
              <tr key={i.id}>
                <td className="td text-xs text-gray-400">{i.lineNo}</td>
                <td className="td font-medium">
                  {i.colourName}
                  {i.remarks && <div className="text-xs font-normal text-gray-500">{i.remarks}</div>}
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
                <td className="td num">{a.available.toLocaleString("en-IN")}</td>
                <td className={cn("td num", a.shortage > 0 ? "font-semibold text-red-600" : "text-gray-300")}>{a.shortage.toLocaleString("en-IN")}</td>
                <td className="td">
                  <AvailabilityBadge state={a.state} />
                </td>
                {items.some((x) => x.otherDemand) && (
                  <td className="td text-xs text-gray-500">{i.otherDemand ? `${i.otherDemand} pcs on ${i.otherRequests} other open request(s)` : ""}</td>
                )}
                {actions && <td className="td whitespace-nowrap text-right">{actions(i)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

import type { NextRequest } from "next/server";
import { REQUEST_STATUS_LABEL, STATUS_NOT_SET, TRANSPORT_MODE_LABEL, statusLabel, type RequestStatusName, type TransportModeName } from "@/lib/domain/constants";
import { formatDay, isoToDbDate } from "@/lib/domain/dates";
import { DAY, QTY, exportTable, filtersLine, pcs } from "@/lib/export/table-export";
import { allHistory, historyParams } from "@/lib/server/history";

export const dynamic = "force-dynamic";

/** Request History search results: one row per colour line, with the screen's applied filters. Excel, or PDF with ?format=pdf. */
export async function GET(req: NextRequest) {
  const p = historyParams((k) => req.nextUrl.searchParams.get(k) || undefined);
  const requests = await allHistory(p);
  const items = requests.flatMap((r) => r.items);

  return exportTable(req.nextUrl, {
    title: "Request History",
    fileBase: "Request-History",
    filters: filtersLine(
      [
        p.customer && `Customer: "${p.customer}"`,
        p.salesperson && `Requested By: "${p.salesperson}"`,
        (p.from || p.to) && `Request date: ${p.from ? formatDay(p.from) : "any"} to ${p.to ? formatDay(p.to) : "any"}`,
        p.status && `Live Status: ${p.status === STATUS_NOT_SET ? "Not set" : (REQUEST_STATUS_LABEL[p.status as RequestStatusName] ?? p.status)}`,
        p.transport && `Mode of Transport: ${TRANSPORT_MODE_LABEL[p.transport as TransportModeName] ?? p.transport}`,
      ],
      "All requests (no filters)",
    ),
    summary: [
      { label: "Requests", value: requests.length.toLocaleString("en-IN") },
      { label: "Colour lines", value: items.length.toLocaleString("en-IN") },
      { label: "Requested", value: pcs(items.reduce((s, i) => s + i.quantity, 0)) },
      { label: "Issued", value: pcs(items.reduce((s, i) => s + i.issuedQty, 0)) },
      { label: "Remaining", value: pcs(items.reduce((s, i) => s + i.remaining, 0)) },
    ],
    columns: [
      { header: "Request ID", width: 16 },
      { header: "Request Date", width: 13, numFmt: DAY },
      { header: "Customer Name", width: 24 },
      { header: "Requested By", width: 18 },
      { header: "Line", width: 6, kind: "int" },
      { header: "Colour Name", width: 26 },
      { header: "Series", width: 12 },
      { header: "Colour Code", width: 11 },
      { header: "Size (inches)", width: 11 },
      { header: "Thickness", width: 10 },
      { header: "Finish Type", width: 11 },
      { header: "Requested", width: 10, numFmt: QTY },
      { header: "Issued", width: 9, numFmt: QTY },
      { header: "Remaining", width: 10, numFmt: QTY },
      { header: "Live Status", width: 13 },
      { header: "Mode of Transport", width: 14 },
      { header: "Tracking No. / Person", width: 22 },
      { header: "Dispatches", width: 22 },
      { header: "Line Remarks", width: 24 },
      { header: "Request Remarks", width: 30 },
    ],
    rows: requests.flatMap((r) =>
      r.items.map((i) => [
        r.requestNo,
        isoToDbDate(r.requestDate),
        r.customerName,
        r.salesperson,
        i.lineNo,
        i.colourName,
        i.seriesName,
        i.colourCode,
        i.size,
        i.thickness,
        i.finish,
        i.quantity,
        i.issuedQty,
        i.remaining,
        statusLabel(r.status, r.statusOther),
        r.transportMode ? TRANSPORT_MODE_LABEL[r.transportMode] : "",
        r.transportMode === "COURIER" ? r.trackingNumber : r.transportMode === "BY_HAND" ? r.handPersonName : r.transportMode === "OTHER" ? r.transportOther : null,
        r.dispatches.map((d) => d.dispatchNo).join(", "),
        i.remarks,
        r.remarks,
      ]),
    ),
  });
}

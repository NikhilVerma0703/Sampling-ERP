import type { NextRequest } from "next/server";
import { AVAILABILITY_LABEL } from "@/lib/domain/availability";
import { REQUEST_STATUS_LABEL, STATUS_NOT_SET, TRANSPORT_MODE_LABEL, statusLabel, type RequestStatusName } from "@/lib/domain/constants";
import { formatDay, isoToDbDate } from "@/lib/domain/dates";
import { transportSummary } from "@/lib/domain/transport";
import { DAY, QTY, exportTable, filtersLine, pcs } from "@/lib/export/table-export";
import { requestParams } from "@/lib/request-params";
import { listRequests } from "@/lib/server/requests";

export const dynamic = "force-dynamic";

const AVAILABILITY_FILTER: Record<string, string> = { ...AVAILABILITY_LABEL, SHORT: "Has a shortage", ISSUED: "Fully issued" };

/** Request lines (one row per colour/specification) with the screen's applied filters and sort. Excel, or PDF with ?format=pdf. */
export async function GET(req: NextRequest) {
  const base = requestParams((k) => req.nextUrl.searchParams.get(k) || undefined);
  const rows: Awaited<ReturnType<typeof listRequests>>["rows"] = [];
  for (let page = 1; page <= 100; page++) {
    const res = await listRequests({ ...base, page, pageSize: 100 }, { stock: false });
    rows.push(...res.rows);
    if (rows.length >= res.total || res.rows.length === 0) break;
  }
  const items = rows.flatMap((r) => r.items);
  const sum = (f: (a: (typeof items)[number]["availability"]) => number) => items.reduce((s, i) => s + f(i.availability), 0);

  return exportTable(req.nextUrl, {
    title: "Sample Requests",
    fileBase: "Sample-Requests",
    filters: filtersLine(
      [
        base.q && `Search: "${base.q}"`,
        base.status && `Live Status: ${base.status === STATUS_NOT_SET ? "Not set" : REQUEST_STATUS_LABEL[base.status as RequestStatusName]}`,
        base.availability && `Availability: ${AVAILABILITY_FILTER[base.availability] ?? base.availability}`,
        base.transport && `Mode of Transport: ${TRANSPORT_MODE_LABEL[base.transport] ?? base.transport}`,
        base.salesperson && `Requested By: ${base.salesperson}`,
        base.source && `Source: ${base.source === "UPLOAD" ? "Excel upload" : "Manual entry"}`,
        (base.from || base.to) && `Request date: ${base.from ? formatDay(base.from) : "any"} to ${base.to ? formatDay(base.to) : "any"}`,
      ],
      "All requests (no filters)",
    ),
    summary: [
      { label: "Requests", value: rows.length.toLocaleString("en-IN") },
      { label: "Colour lines", value: items.length.toLocaleString("en-IN") },
      { label: "Requested", value: pcs(sum((a) => a.requested)) },
      { label: "Issued", value: pcs(sum((a) => a.issued)) },
      { label: "Shortage", value: pcs(sum((a) => a.shortage)) },
    ],
    columns: [
      { header: "Request ID", width: 16 },
      { header: "Request Date", width: 13, numFmt: DAY },
      { header: "Customer Name", width: 24 },
      { header: "Requested By", width: 18 },
      { header: "Line", width: 6, kind: "int" },
      { header: "Series", width: 12 },
      { header: "Colour Code", width: 11 },
      { header: "Colour Name", width: 26 },
      { header: "Size (inches)", width: 11 },
      { header: "Thickness", width: 10 },
      { header: "Finish Type", width: 11 },
      { header: "Requested", width: 10, numFmt: QTY },
      { header: "Issued", width: 9, numFmt: QTY },
      { header: "Available", width: 10, numFmt: QTY },
      { header: "Shortage", width: 10, numFmt: QTY },
      { header: "Availability", width: 12 },
      { header: "Live Status", width: 13 },
      { header: "Mode of Transport", width: 24 },
      { header: "Remarks", width: 30 },
    ],
    rows: rows.flatMap((r) =>
      r.items.map((i) => [
        r.requestNo,
        isoToDbDate(r.requestDate),
        r.customerName,
        r.salesperson,
        i.lineNo,
        i.seriesName,
        i.colourCode,
        i.colourName,
        i.size,
        i.thickness,
        i.finish,
        i.availability.requested,
        i.availability.issued,
        i.availability.available,
        i.availability.shortage,
        AVAILABILITY_LABEL[i.availability.state],
        statusLabel(r.status, r.statusOther),
        transportSummary(r),
        [r.remarks, i.remarks].filter(Boolean).join(" | "),
      ]),
    ),
  });
}

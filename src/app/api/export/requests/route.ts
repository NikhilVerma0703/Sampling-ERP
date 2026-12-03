import { NextResponse, type NextRequest } from "next/server";
import { AVAILABILITY_LABEL } from "@/lib/domain/availability";
import { REQUEST_STATUS_LABEL } from "@/lib/domain/constants";
import { isoToDbDate, todayIso } from "@/lib/domain/dates";
import { tableToXlsx } from "@/lib/excel/stock-excel";
import { requestParams } from "@/lib/request-params";
import { listRequests } from "@/lib/server/requests";
import { transportSummary } from "@/lib/domain/transport";

export const dynamic = "force-dynamic";

/** Request lines (one row per colour/specification) with the same filters as the screen. */
export async function GET(req: NextRequest) {
  const base = requestParams((k) => req.nextUrl.searchParams.get(k) || undefined);
  const rows: Awaited<ReturnType<typeof listRequests>>["rows"] = [];
  for (let page = 1; page <= 100; page++) {
    const res = await listRequests({ ...base, page, pageSize: 100 });
    rows.push(...res.rows);
    if (rows.length >= res.total || res.rows.length === 0) break;
  }
  const buf = await tableToXlsx(
    "Requests",
    [
      { header: "Request ID", width: 16 },
      { header: "Request Date", width: 13, numFmt: "dd-mmm-yyyy" },
      { header: "Customer Name", width: 24 },
      { header: "Salesperson", width: 18 },
      { header: "Line", width: 6 },
      { header: "Series", width: 12 },
      { header: "Colour Code", width: 11 },
      { header: "Colour Name", width: 26 },
      { header: "Size (inches)", width: 11 },
      { header: "Thickness", width: 10 },
      { header: "Finish Type", width: 11 },
      { header: "Requested", width: 10 },
      { header: "Issued", width: 9 },
      { header: "Available", width: 10 },
      { header: "Shortage", width: 10 },
      { header: "Availability", width: 12 },
      { header: "Live Status", width: 13 },
      { header: "Mode of Transport", width: 24 },
      { header: "Remarks", width: 30 },
    ],
    rows.flatMap((r) =>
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
        r.status === "OTHER" && r.statusOther ? r.statusOther : REQUEST_STATUS_LABEL[r.status],
        transportSummary(r),
        [r.remarks, i.remarks].filter(Boolean).join(" | "),
      ]),
    ),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="Sample-Requests-${todayIso()}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

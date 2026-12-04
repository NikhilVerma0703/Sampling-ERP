import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_STATUS_LABEL } from "@/lib/domain/constants";
import { isoToDbDate, todayIso } from "@/lib/domain/dates";
import { TRANSPORT_MODE_LABEL } from "@/lib/domain/constants";
import { tableToXlsx } from "@/lib/excel/stock-excel";
import { allHistory, historyParams } from "@/lib/server/history";

export const dynamic = "force-dynamic";

/** Request History search results: one row per colour line, same filters as the screen. */
export async function GET(req: NextRequest) {
  const p = historyParams((k) => req.nextUrl.searchParams.get(k) || undefined);
  const requests = await allHistory(p);
  const buf = await tableToXlsx(
    "Request History",
    [
      { header: "Request ID", width: 16 },
      { header: "Request Date", width: 13, numFmt: "dd-mmm-yyyy" },
      { header: "Customer Name", width: 24 },
      { header: "Salesperson", width: 18 },
      { header: "Line", width: 6 },
      { header: "Colour Name", width: 26 },
      { header: "Series", width: 12 },
      { header: "Colour Code", width: 11 },
      { header: "Size (inches)", width: 11 },
      { header: "Thickness", width: 10 },
      { header: "Finish Type", width: 11 },
      { header: "Requested", width: 10 },
      { header: "Issued", width: 9 },
      { header: "Remaining", width: 10 },
      { header: "Live Status", width: 13 },
      { header: "Mode of Transport", width: 14 },
      { header: "Tracking No. / Person", width: 22 },
      { header: "Dispatches", width: 22 },
      { header: "Line Remarks", width: 24 },
      { header: "Request Remarks", width: 30 },
    ],
    requests.flatMap((r) =>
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
        r.status === "OTHER" && r.statusOther ? r.statusOther : REQUEST_STATUS_LABEL[r.status],
        r.transportMode ? TRANSPORT_MODE_LABEL[r.transportMode] : "",
        r.transportMode === "COURIER" ? r.trackingNumber : r.transportMode === "BY_HAND" ? r.handPersonName : r.transportMode === "OTHER" ? r.transportOther : null,
        r.dispatches.map((d) => d.dispatchNo).join(", "),
        i.remarks,
        r.remarks,
      ]),
    ),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Request-History-${todayIso()}.xlsx"`,
    },
  });
}

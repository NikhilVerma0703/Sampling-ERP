import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_STATUS_LABEL, TRANSPORT_MODE_LABEL } from "@/lib/domain/constants";
import { todayIso } from "@/lib/domain/dates";
import { transportDetail } from "@/lib/domain/transport";
import { tableToXlsx } from "@/lib/excel/stock-excel";
import { allDispatches, dispatchParams } from "@/lib/server/dispatches";

export const dynamic = "force-dynamic";

/** Dispatch Tracking: one row per colour line sent, same filters as the screen. */
export async function GET(req: NextRequest) {
  const p = dispatchParams((k) => req.nextUrl.searchParams.get(k) || undefined);
  const dispatches = await allDispatches(p);
  const buf = await tableToXlsx(
    "Dispatch Tracking",
    [
      { header: "Dispatch No.", width: 16 },
      { header: "Dispatch Date", width: 13, numFmt: "dd-mmm-yyyy" },
      { header: "Request ID", width: 16 },
      { header: "Customer Name", width: 24 },
      { header: "Salesperson", width: 18 },
      { header: "Request Status", width: 13 },
      { header: "Mode of Transport", width: 14 },
      { header: "Tracking No. / Person", width: 22 },
      { header: "Line", width: 6 },
      { header: "Colour Name", width: 26 },
      { header: "Series", width: 12 },
      { header: "Colour Code", width: 11 },
      { header: "Size (inches)", width: 11 },
      { header: "Thickness", width: 10 },
      { header: "Finish Type", width: 11 },
      { header: "Pieces Sent", width: 10 },
      { header: "Dispatch Remarks", width: 30 },
    ],
    dispatches.flatMap((d) =>
      d.lines.map((l) => [
        d.dispatchNo,
        d.dispatchDate,
        d.request.requestNo,
        d.request.customerName,
        d.request.salesperson,
        d.request.status === "OTHER" && d.request.statusOther ? d.request.statusOther : REQUEST_STATUS_LABEL[d.request.status],
        d.transportMode ? TRANSPORT_MODE_LABEL[d.transportMode] : "",
        transportDetail(d),
        l.lineNo,
        l.colourName,
        l.seriesName,
        l.colourCode,
        l.size,
        l.thickness,
        l.finish,
        l.quantity,
        d.remarks,
      ]),
    ),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Dispatch-Tracking-${todayIso()}.xlsx"`,
    },
  });
}

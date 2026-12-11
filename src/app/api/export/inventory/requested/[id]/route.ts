import { NextResponse, type NextRequest } from "next/server";
import { DAY, QTY, exportTable, pcs } from "@/lib/export/table-export";
import { combinationTitle, getRequestHistory } from "@/lib/server/inventory";

export const dynamic = "force-dynamic";

/** Request History of one stock combination (Complete Details of Total Requested Qty). Excel, or PDF with ?format=pdf. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getRequestHistory(id);
  if (!data) return NextResponse.json({ error: "Stock combination not found" }, { status: 404 });
  const { item, rows, total } = data;
  const name = [item.colour.series.name, item.colour.name, item.size.value, item.thickness.value, item.finish.value].join("-").replace(/×/g, "x").replace(/[^A-Za-z0-9.-]+/g, "-");

  return exportTable(req.nextUrl, {
    title: "Request History",
    fileBase: `Request-History-${name}`,
    filters: [`${combinationTitle(item)}${item.colour.code ? ` (Colour Code ${item.colour.code})` : ""}`, "Every request for this combination, whatever its Live Status, newest first"],
    summary: [
      { label: "Total requested qty", value: pcs(total) },
      { label: "Requests", value: rows.length.toLocaleString("en-IN") },
      { label: "Current balance", value: pcs(item.quantity) },
    ],
    columns: [
      { header: "S.No.", width: 7 },
      { header: "Date of Request", width: 14, numFmt: DAY },
      { header: "Customer Name", width: 30 },
      { header: "Requested By", width: 20 },
      { header: "Requested Quantity", width: 16, numFmt: QTY },
      { header: "Request No.", width: 14 },
    ],
    rows: [
      ...rows.map((r, i) => [i + 1, r.requestDate, r.customerName, r.salesperson, r.quantity, r.requestNo]),
      [null, null, "Total", null, total, null],
    ],
  });
}

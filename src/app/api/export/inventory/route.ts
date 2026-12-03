import { NextResponse, type NextRequest } from "next/server";
import { todayIso } from "@/lib/domain/dates";
import { tableToXlsx } from "@/lib/excel/stock-excel";
import { listStock, type StockListParams } from "@/lib/server/inventory";

export const dynamic = "force-dynamic";

/** Stock balance export with the same filters as the screen (all pages). */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const get = (k: string) => q.get(k) || undefined;
  const params: StockListParams = {
    q: get("q"),
    seriesId: get("seriesId"),
    sizeId: get("sizeId"),
    thicknessId: get("thicknessId"),
    finishId: get("finishId"),
    stock: get("stock") as StockListParams["stock"],
    sort: get("sort"),
    dir: get("dir") as "asc" | "desc" | undefined,
    page: 1,
    pageSize: 200,
  };
  const rows: Awaited<ReturnType<typeof listStock>>["rows"] = [];
  for (let page = 1; ; page++) {
    const res = await listStock({ ...params, page });
    rows.push(...res.rows);
    if (rows.length >= res.total || res.rows.length === 0) break;
  }
  const buf = await tableToXlsx(
    "Stock Balance",
    [
      { header: "Series", width: 14 },
      { header: "Colour Code", width: 12 },
      { header: "Colour Name", width: 30 },
      { header: "Status", width: 13 },
      { header: "Size (inches)", width: 12 },
      { header: "Thickness", width: 11 },
      { header: "Finish Type", width: 12 },
      { header: "Balance (pcs)", width: 13, numFmt: "#,##0" },
      { header: "Open demand", width: 13, numFmt: "#,##0" },
      { header: "Free after demand", width: 16, numFmt: "#,##0" },
      { header: "Reorder level", width: 13 },
    ],
    rows.map((r) => [r.seriesName, r.code, r.colourName, r.colourStatus === "ACTIVE" ? "Active" : "Discontinued", r.size, r.thickness, r.finish, r.quantity, r.openDemand, r.free, r.reorderLevel]),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="Stock-Balance-${todayIso()}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

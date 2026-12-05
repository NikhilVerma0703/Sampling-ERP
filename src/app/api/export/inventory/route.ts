import { NextResponse, type NextRequest } from "next/server";
import { todayIso } from "@/lib/domain/dates";
import { groupNumber } from "@/lib/domain/stock-groups";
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
    all: true,
  };
  const { rows } = await listStock(params);
  const buf = await tableToXlsx(
    "Stock Balance",
    [
      // Catalogue order: series no. · colour no. · size no. (e.g. 1.2.3); a running number when sorted by a column.
      { header: "S.No", width: 9 },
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
    ],
    rows.map((r, i) => [r.group ? groupNumber(r.group, "size") : i + 1, r.seriesName, r.code, r.colourName, r.colourStatus === "ACTIVE" ? "Active" : "Discontinued", r.size, r.thickness, r.finish, r.quantity, r.openDemand, r.free]),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="Stock-Balance-${todayIso()}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

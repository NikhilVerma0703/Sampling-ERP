import type { NextRequest } from "next/server";
import { groupNumber } from "@/lib/domain/stock-groups";
import { QTY, exportTable, filtersLine, pcs } from "@/lib/export/table-export";
import { listColours, listSeries } from "@/lib/server/colours";
import { listStock, type StockListParams } from "@/lib/server/inventory";
import { listSpecOptions } from "@/lib/server/specs";

export const dynamic = "force-dynamic";

const STOCK_FILTER: Record<string, string> = { in: "In stock", out: "Out of stock", short: "Short vs open requests" };

/** Stock balance with the screen's applied filters and sort (all pages). Excel, or PDF with ?format=pdf. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const get = (k: string) => q.get(k) || undefined;
  const params: StockListParams = {
    q: get("q"),
    seriesId: get("seriesId"),
    colourId: get("colourId"),
    sizeId: get("sizeId"),
    thicknessId: get("thicknessId"),
    finishId: get("finishId"),
    stock: get("stock") as StockListParams["stock"],
    sort: get("sort"),
    dir: get("dir") as "asc" | "desc" | undefined,
    all: true,
  };
  const [{ rows }, series, colours, specs] = await Promise.all([listStock(params), listSeries(), listColours(), listSpecOptions()]);
  const specName = (id?: string) => specs.find((s) => s.id === id)?.value ?? id;
  const colour = colours.find((c) => c.id === params.colourId);

  return exportTable(req.nextUrl, {
    title: "Stock Balance",
    fileBase: "Stock-Balance",
    filters: filtersLine(
      [
        params.q && `Search: "${params.q}"`,
        params.seriesId && `Series: ${series.find((s) => s.id === params.seriesId)?.name ?? params.seriesId}`,
        params.colourId && `Colour: ${colour ? `${colour.name}${colour.code ? ` (${colour.code})` : ""}` : params.colourId}`,
        params.sizeId && `Size: ${specName(params.sizeId)}`,
        params.thicknessId && `Thickness: ${specName(params.thicknessId)}`,
        params.finishId && `Finish: ${specName(params.finishId)}`,
        params.stock && `Stock: ${STOCK_FILTER[params.stock] ?? params.stock}`,
      ],
      "All stock combinations (no filters)",
    ),
    summary: [
      { label: "Combinations", value: rows.length.toLocaleString("en-IN") },
      { label: "In stock", value: pcs(rows.reduce((s, r) => s + r.quantity, 0)) },
      { label: "Open demand", value: pcs(rows.reduce((s, r) => s + r.openDemand, 0)) },
    ],
    columns: [
      // Catalogue order: series no. · colour no. · size no. (e.g. 1.2.3); a running number when sorted by a column.
      { header: "S.No", width: 9 },
      { header: "Series", width: 14 },
      { header: "Colour Code", width: 12 },
      { header: "Colour Name", width: 30 },
      { header: "Status", width: 13 },
      { header: "Size (inches)", width: 12 },
      { header: "Thickness", width: 11 },
      { header: "Finish Type", width: 12 },
      { header: "Balance (pcs)", width: 13, numFmt: QTY },
      { header: "Open demand", width: 13, numFmt: QTY },
      { header: "Free after demand", width: 16, numFmt: QTY },
      { header: "Total requested qty", width: 17, numFmt: QTY },
    ],
    rows: rows.map((r, i) => [r.group ? groupNumber(r.group, "size") : i + 1, r.seriesName, r.code, r.colourName, r.colourStatus === "ACTIVE" ? "Active" : "Discontinued", r.size, r.thickness, r.finish, r.quantity, r.openDemand, r.free, r.totalRequested]),
  });
}

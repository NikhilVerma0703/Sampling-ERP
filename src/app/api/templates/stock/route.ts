import { NextResponse } from "next/server";
import { todayIso } from "@/lib/domain/dates";
import { buildStockTemplate } from "@/lib/excel/stock-excel";
import { listColours } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";

export const dynamic = "force-dynamic";

export async function GET() {
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  const buf = await buildStockTemplate({ colours, ...specs });
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="Stock-Entry-Template-${todayIso()}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

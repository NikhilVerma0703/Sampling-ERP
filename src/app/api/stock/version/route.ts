import { NextResponse } from "next/server";
import { stockVersion } from "@/lib/server/stock-version";

export const dynamic = "force-dynamic";

/** Changes whenever any stock balance changes (see stockVersion). Polled by StockAutoRefresh. */
export async function GET() {
  return NextResponse.json({ version: await stockVersion() }, { headers: { "Cache-Control": "no-store" } });
}

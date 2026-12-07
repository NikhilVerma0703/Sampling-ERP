import { NextResponse } from "next/server";
import { requestsVersion } from "@/lib/server/stock-version";

export const dynamic = "force-dynamic";

/** Changes whenever a request is added, edited or deleted, or stock moves (see requestsVersion). Polled by All Requests. */
export async function GET() {
  return NextResponse.json({ version: await requestsVersion() }, { headers: { "Cache-Control": "no-store" } });
}

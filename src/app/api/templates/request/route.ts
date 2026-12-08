import { NextResponse } from "next/server";
import { z } from "zod";
import { buildRequestTemplate } from "@/lib/excel/request-template";
import { listColours } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";
import { todayIso } from "@/lib/domain/dates";

export const dynamic = "force-dynamic";

/** Optional: the company name printed on the form's letterhead and page footer (COMPANY_NAME in .env). */
const company = () => process.env.COMPANY_NAME?.trim() || null;

const xlsxHeaders = (name: string) => ({
  "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "content-disposition": `attachment; filename="${name}"`,
  "cache-control": "no-store",
});

/** The blank Sampling Request Form for salespersons, with today's colour master and options. */
export async function GET() {
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  const buf = await buildRequestTemplate({ colours, ...specs, company: company() });
  return new NextResponse(new Uint8Array(buf), { headers: xlsxHeaders(`Sampling-Request-Form-${todayIso()}.xlsx`) });
}

const requestSchema = z.object({
  requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  customerName: z.string().max(200),
  salesperson: z.string().max(120),
  remarks: z.string().max(1000).nullable().optional(),
  lines: z
    .array(
      z.object({
        series: z.string().max(80),
        colour: z.string().max(200),
        size: z.string().max(40),
        thickness: z.string().max(40),
        finish: z.string().max(40),
        quantity: z.number().int().nullable(),
        remarks: z.string().max(500).nullable().optional(),
      }),
    )
    .max(2000),
});

/** A request entered in the app, written into the same Request Form (details + lines). */
export async function POST(req: Request) {
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse("Invalid request", { status: 400 });
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  const buf = await buildRequestTemplate({ colours, ...specs, company: company(), request: parsed.data });
  return new NextResponse(new Uint8Array(buf), { headers: xlsxHeaders("Sampling-Request.xlsx") });
}

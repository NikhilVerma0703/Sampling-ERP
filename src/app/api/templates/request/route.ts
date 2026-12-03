import { NextResponse } from "next/server";
import { z } from "zod";
import { buildRequestTemplate } from "@/lib/excel/request-template";
import { listColours } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";
import { todayIso } from "@/lib/domain/dates";

export const dynamic = "force-dynamic";

const xlsxHeaders = (name: string) => ({
  "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "content-disposition": `attachment; filename="${name}"`,
  "cache-control": "no-store",
});

/** Blank Sampling Request Form with the current colour master and options. */
export async function GET() {
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  const buf = await buildRequestTemplate({ colours, ...specs, blankRows: 300 });
  return new NextResponse(new Uint8Array(buf), { headers: xlsxHeaders(`Sampling-Request-Form-${todayIso()}.xlsx`) });
}

const rowsSchema = z.object({
  rows: z
    .array(
      z.object({
        requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        customerName: z.string().max(200),
        salesperson: z.string().max(120),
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

/** The in-app form, written back into the same Excel template (filled rows + blank rows). */
export async function POST(req: Request) {
  const parsed = rowsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new NextResponse("Invalid rows", { status: 400 });
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  const buf = await buildRequestTemplate({ colours, ...specs, rows: parsed.data.rows, blankRows: 50 });
  return new NextResponse(new Uint8Array(buf), { headers: xlsxHeaders("Sampling-Request.xlsx") });
}

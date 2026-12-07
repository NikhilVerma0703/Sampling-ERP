import { NextResponse, type NextRequest } from "next/server";
import { todayIso } from "@/lib/domain/dates";
import { isReportKey } from "@/lib/domain/mis-reports";
import { reportToXlsx } from "@/lib/excel/report-excel";
import { reportToPdf } from "@/lib/pdf/report-pdf";
import { buildReportExport } from "@/lib/server/mis/export";

export const dynamic = "force-dynamic";

/** MIS report as Excel (?format=xlsx, default) or PDF (?format=pdf), with the screen's filters, search and sort. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  if (!isReportKey(report)) return new NextResponse("Unknown report", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const data = await buildReportExport(report, (k) => sp.get(k) ?? undefined);
  const name = `${data.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/-+$/, "")}-${todayIso()}`;

  if (sp.get("format") === "pdf") {
    const bytes = await reportToPdf(data);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "no-store" },
    });
  }
  const buf = await reportToXlsx(data);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

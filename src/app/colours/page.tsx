import type { Metadata } from "next";
import { Palette } from "lucide-react";
import { ColourTable, type ColourRow } from "@/components/colours/ColourTable";
import { MasterImport } from "@/components/colours/MasterImport";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/basics";
import { listSeries } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";

export const metadata: Metadata = { title: "Colour Master" };
export const dynamic = "force-dynamic";

export default async function ColoursPage() {
  const [colours, series, stock, lines] = await Promise.all([
    // Listed by S.NO. (1, 2, 3…); a colour added later comes after the others.
    prisma.colour.findMany({ include: { series: true }, orderBy: { serialNo: "asc" } }),
    listSeries(),
    prisma.stockItem.groupBy({ by: ["colourId"], _sum: { quantity: true }, _count: { _all: true } }),
    prisma.requestItem.groupBy({ by: ["colourId"], _count: { _all: true } }),
  ]);
  const stockBy = new Map(stock.map((s) => [s.colourId, s]));
  const linesBy = new Map(lines.map((l) => [l.colourId, l._count._all]));
  const rows: ColourRow[] = colours.map((c) => ({
    id: c.id,
    serialNo: c.serialNo,
    seriesId: c.seriesId,
    seriesName: c.series.name,
    code: c.code,
    name: c.name,
    status: c.status,
    source: c.source,
    notes: c.notes,
    stockLines: stockBy.get(c.id)?._count._all ?? 0,
    stockQty: stockBy.get(c.id)?._sum.quantity ?? 0,
    requestLines: linesBy.get(c.id) ?? 0,
  }));

  return (
    <>
      <PageHeader
        title="Colour Master"
        description="Series → Colour Code → Colour Name. Codes are optional. Every request and stock line points to one of these colours."
        actions={<MasterImport />}
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Colours" value={rows.length} icon={<Palette className="h-5 w-5" />} />
        <StatCard label="Series" value={series.length} />
        <StatCard label="Without code" value={rows.filter((r) => !r.code).length} tone="amber" />
        <StatCard label="Discontinued" value={rows.filter((r) => r.status === "DISCONTINUED").length} tone="red" />
      </div>
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Palette className="h-6 w-6" />}
            title="No colours yet"
            description="Import your colour master Excel sheet (PACIFIC colour-code layout or Series / Code / Name columns), or add colours one by one."
            action={<MasterImport />}
          />
        </div>
      ) : (
        <ColourTable rows={rows} series={series} />
      )}
    </>
  );
}

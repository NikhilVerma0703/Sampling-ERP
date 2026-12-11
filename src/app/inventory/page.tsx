import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { StockTable } from "@/components/inventory/StockTable";
import { StockAutoRefresh } from "@/components/stock/StockAutoRefresh";
import { PageHeader, StatCard } from "@/components/ui/basics";
import { ExportButtons } from "@/components/ui/ExportButtons";
import { listColours, listSeries } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { listStock, type StockListParams } from "@/lib/server/inventory";
import { listSpecOptions } from "@/lib/server/specs";
import { requestsVersion } from "@/lib/server/stock-version";
import { intParam, param } from "@/lib/utils";

export const metadata: Metadata = { title: "Stock Balance" };
export const dynamic = "force-dynamic";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const params: StockListParams = {
    q: param(sp, "q"),
    seriesId: param(sp, "seriesId"),
    colourId: param(sp, "colourId"),
    sizeId: param(sp, "sizeId"),
    thicknessId: param(sp, "thicknessId"),
    finishId: param(sp, "finishId"),
    stock: param(sp, "stock") as StockListParams["stock"],
    sort: param(sp, "sort"),
    dir: param(sp, "dir") as "asc" | "desc" | undefined,
    page: intParam(sp, "page", 1),
    pageSize: intParam(sp, "pageSize", 25),
  };
  // Open demand and Total requested qty depend on requests too: refresh when stock moves or a request is added, edited or deleted.
  const version = await requestsVersion();
  const [data, series, colours, specs, totals] = await Promise.all([
    listStock(params),
    listSeries(),
    listColours(),
    listSpecOptions(),
    prisma.stockItem.aggregate({ _sum: { quantity: true }, _count: { _all: true } }),
  ]);
  const zero = await prisma.stockItem.count({ where: { quantity: 0 } });
  const opts = (kind: string) => specs.filter((s) => s.kind === kind).map((s) => ({ value: s.id, label: s.value }));
  const exportQs = new URLSearchParams(Object.entries(params).filter(([k, v]) => v != null && !["page", "pageSize"].includes(k)).map(([k, v]) => [k, String(v)])).toString();

  return (
    <>
      <PageHeader
        title="Stock Balance"
        description="One balance per Series + Code + Colour + Size + Thickness + Finish, listed series by series, colour by colour and size by size. Open demand = pieces still to issue on open requests (Live Status not set, Pending or Other). Total requested qty = every piece ever requested for the combination, on requests of any status."
        actions={
          <ExportButtons href={`/api/export/inventory?${exportQs}`} />
        }
      />
      <SectionTabs section="inventory" />
      <StockAutoRefresh version={version} url="/api/requests/version" />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="Total pieces in stock" value={(totals._sum.quantity ?? 0).toLocaleString("en-IN")} icon={<Boxes className="h-5 w-5" />} />
        <StatCard label="Stock combinations" value={totals._count._all.toLocaleString("en-IN")} hint="colour + size + thickness + finish" />
        <StatCard label="Out of stock" value={zero} tone="red" href="/inventory?stock=out" />
      </div>
      <StockTable
        rows={data.rows}
        total={data.total}
        page={data.page}
        pageSize={data.pageSize}
        grouped={data.grouped}
        series={series.map((s) => ({ value: s.id, label: s.name }))}
        colours={colours.map((c) => ({ value: c.id, label: c.code ? `${c.code} · ${c.name}` : c.name, seriesId: c.seriesId, seriesName: c.seriesName }))}
        sizes={opts("SIZE")}
        thicknesses={opts("THICKNESS")}
        finishes={opts("FINISH")}
      />
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RequestDetailView, type DetailProps } from "@/components/requests/RequestDetailView";
import { StockAutoRefresh } from "@/components/stock/StockAutoRefresh";
import { PageHeader } from "@/components/ui/basics";
import { dbDateToIso } from "@/lib/domain/dates";
import { transportSummary } from "@/lib/domain/transport";
import { listColours } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";
import { getRequestDetail } from "@/lib/server/requests";
import { stockVersion } from "@/lib/server/stock-version";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const r = await getRequestDetail(id);
  return { title: r ? `${r.requestNo} · ${r.customerName}` : "Request" };
}

export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const version = await stockVersion();
  const [r, colours, specs] = await Promise.all([getRequestDetail(id), listColours(), specLists()]);
  if (!r) notFound();

  const request: DetailProps["request"] = {
    id: r.id,
    requestNo: r.requestNo,
    requestDate: r.requestDate,
    customerName: r.customerName,
    salesperson: r.salesperson,
    source: r.source,
    upload: r.upload ? { id: r.upload.id, fileName: r.upload.fileName } : null,
    status: r.status,
    statusOther: r.statusOther,
    transport: { transportMode: r.transportMode, trackingNumber: r.trackingNumber, handPersonName: r.handPersonName, transportOther: r.transportOther },
    remarks: r.remarks,
    createdAt: r.createdAt.toISOString(),
    items: r.items,
    summary: r.summary,
    dispatches: r.dispatches.map((d) => ({
      id: d.id,
      dispatchNo: d.dispatchNo,
      dispatchDate: dbDateToIso(d.dispatchDate),
      transport: transportSummary(d),
      remarks: d.remarks,
      pieces: d.lines.reduce((s, l) => s + l.quantity, 0),
      lines: d.lines.map((l) => ({
        label: `${l.requestItem.colour.name} · ${l.requestItem.size.value} · ${l.requestItem.thickness.value} · ${l.requestItem.finish.value}`,
        quantity: l.quantity,
      })),
    })),
    history: r.history.map((h) => ({ id: h.id, action: h.action, changes: h.changes, createdAt: h.createdAt.toISOString() })),
    stockLines: r.stockLines,
    stockCheckedAt: r.stockCheckedAt,
  };

  return (
    <>
      <PageHeader title={`${r.requestNo} — ${r.customerName}`} breadcrumb={[{ href: "/requests", label: "Request Management" }]} description={`Requested By ${r.salesperson}`} />
      <StockAutoRefresh version={version} />
      <RequestDetailView request={request} colours={colours} specs={specs} />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { StockAutoRefresh } from "@/components/stock/StockAutoRefresh";
import { Badge, PageHeader } from "@/components/ui/basics";
import { ExportButtons } from "@/components/ui/ExportButtons";
import { formatDay } from "@/lib/domain/dates";
import { combinationTitle, getRequestHistory, getStockItem } from "@/lib/server/inventory";
import { requestsVersion } from "@/lib/server/stock-version";

export const dynamic = "force-dynamic";

const n = (x: number) => x.toLocaleString("en-IN");

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const item = await getStockItem(id);
  return { title: item ? `Request History · ${item.colour.name} ${item.size.value}` : "Request History" };
}

/**
 * Complete Details of Total Requested Qty (Stock Balance): every request ever made
 * for one exact combination of Series, Colour Name, Size, Thickness and Finish Type,
 * whatever its Live Status, with the quantity each asked for.
 */
export default async function RequestHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [data, version] = await Promise.all([getRequestHistory(id), requestsVersion()]);
  if (!data) notFound();
  const { item, rows, total } = data;

  return (
    <>
      <PageHeader
        title="Request History"
        breadcrumb={[{ href: "/inventory", label: "Inventory · Stock Balance" }]}
        description="Every request ever made for this exact combination of Series, Colour Name, Size, Thickness and Finish Type, whatever its Live Status (pending, completed, dispatched or other), newest first."
        actions={rows.length > 0 ? <ExportButtons href={`/api/export/inventory/requested/${item.id}`} /> : undefined}
      />
      <SectionTabs section="inventory" />
      {/* A new, edited or deleted request shows here without a reload. */}
      <StockAutoRefresh version={version} url="/api/requests/version" />

      <div className="card overflow-hidden">
        <div className="border-b border-gray-100 bg-gradient-to-b from-brand-50/60 to-white px-4 py-7 text-center">
          <h2 className="text-xl font-bold tracking-wide text-gray-900 md:text-2xl">{combinationTitle(item)}</h2>
          <p className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-sm text-gray-500">
            {item.colour.code ? (
              <span>
                Colour Code <span className="rounded border border-gray-300 bg-white px-1.5 py-px font-mono text-xs text-gray-700">{item.colour.code}</span>
              </span>
            ) : (
              <span>No colour code</span>
            )}
            {item.colour.status === "DISCONTINUED" && <Badge tone="amber">Discontinued</Badge>}
          </p>
          <dl className="mx-auto mt-5 grid max-w-2xl grid-cols-3 divide-x divide-gray-200 rounded-lg border border-gray-200 bg-white text-center shadow-sm">
            <Figure label="Total requested qty" value={`${n(total)} pcs`} strong />
            <Figure label="Requests" value={n(rows.length)} />
            <Figure label="Current balance" value={`${n(item.quantity)} pcs`} href={`/inventory/transactions?stockItemId=${item.id}`} />
          </dl>
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-12 text-center text-sm text-gray-500">
            <ClipboardList className="h-8 w-8 text-gray-300" />
            No request has asked for this combination yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead>
                <tr>
                  <th className="th w-20 text-center">S.No.</th>
                  <th className="th w-40">Date of Request</th>
                  <th className="th">Customer Name</th>
                  <th className="th">Requested By</th>
                  <th className="th w-48 text-right">Requested Quantity</th>
                  <th className="th w-36">Request No.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {rows.map((r, i) => (
                  <tr key={r.requestId} className="hover:bg-gray-50/70">
                    <td className="td text-center tabular-nums text-gray-500">{i + 1}</td>
                    <td className="td whitespace-nowrap tabular-nums">{formatDay(r.requestDate)}</td>
                    <td className="td font-medium text-gray-900">{r.customerName}</td>
                    <td className="td">{r.salesperson}</td>
                    <td className="td num font-semibold text-gray-900">
                      {n(r.quantity)} <span className="text-xs font-normal text-gray-500">pcs</span>
                    </td>
                    <td className="td whitespace-nowrap">
                      <Link href={`/requests/${r.requestId}`} className="request-link" title={`Open ${r.requestNo}`}>
                        {r.requestNo}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 bg-gray-50">
                  <td className="td" />
                  <td colSpan={3} className="td font-semibold text-gray-700">
                    Total · {n(rows.length)} request{rows.length === 1 ? "" : "s"}
                  </td>
                  <td className="td num text-base font-bold text-gray-900">
                    {n(total)} <span className="text-xs font-normal text-gray-500">pcs</span>
                  </td>
                  <td className="td" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function Figure({ label, value, strong, href }: { label: string; value: string; strong?: boolean; href?: string }) {
  const body = (
    <>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className={strong ? "mt-0.5 text-xl font-bold text-brand-700" : "mt-0.5 text-lg font-semibold text-gray-900"}>{value}</dd>
    </>
  );
  return href ? (
    <Link href={href} className="block px-4 py-3 hover:bg-gray-50" title="Stock transactions of this combination">
      {body}
    </Link>
  ) : (
    <div className="px-4 py-3">{body}</div>
  );
}

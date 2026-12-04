import type { Metadata } from "next";
import Link from "next/link";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { Badge, PageHeader } from "@/components/ui/basics";
import { ClearFilters, DateFilter, FilterSelect, Pagination, SearchBox } from "@/components/ui/ListControls";
import { STOCK_ENTRY_KIND_LABEL, STOCK_TXN_LABEL } from "@/lib/domain/constants";
import { formatDateTime, formatDay } from "@/lib/domain/dates";
import { getStockItem, listTransactions } from "@/lib/server/inventory";
import { intParam, param } from "@/lib/utils";
import type { StockTxnType } from "@prisma/client";

export const metadata: Metadata = { title: "Stock Transactions" };
export const dynamic = "force-dynamic";

const TONE = { ADDITION: "green", DEDUCTION: "blue", ADJUSTMENT_IN: "violet", ADJUSTMENT_OUT: "amber" } as const;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const stockItemId = param(sp, "stockItemId");
  const [data, item] = await Promise.all([
    listTransactions({
      q: param(sp, "q"),
      type: param(sp, "type") as StockTxnType | undefined,
      from: param(sp, "from"),
      to: param(sp, "to"),
      stockItemId,
      page: intParam(sp, "page", 1),
      pageSize: intParam(sp, "pageSize", 50),
    }),
    stockItemId ? getStockItem(stockItemId) : null,
  ]);

  return (
    <>
      <PageHeader
        title="Stock Transactions"
        description={
          item ? (
            <>
              History of <b>{item.colour.name}</b> ({item.colour.series.name}
              {item.colour.code ? ` · ${item.colour.code}` : ""}) · {item.size.value} · {item.thickness.value} · {item.finish.value} — current balance{" "}
              <b>{item.quantity.toLocaleString("en-IN")}</b> pcs.{" "}
              <Link href="/inventory/transactions" className="text-brand hover:underline">
                Show all
              </Link>
            </>
          ) : (
            "Every addition, issue and adjustment, newest first. Entries are permanent; corrections are made with an adjustment."
          )
        }
      />
      <SectionTabs section="inventory" />
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
          <SearchBox placeholder="Colour, code, SR / DS / SE no., remarks…" />
          <FilterSelect
            paramKey="type"
            placeholder="All types"
            options={Object.entries(STOCK_TXN_LABEL).map(([value, label]) => ({ value, label }))}
          />
          <DateFilter paramKey="from" label="From" />
          <DateFilter paramKey="to" label="To" />
          <ClearFilters keys={["q", "type", "from", "to", "stockItemId"]} />
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100">
            <thead>
              <tr>
                <th className="th">Date</th>
                <th className="th">Type</th>
                <th className="th">Colour</th>
                <th className="th">Size</th>
                <th className="th">Thickness</th>
                <th className="th">Finish</th>
                <th className="th text-right">Qty</th>
                <th className="th text-right">Before</th>
                <th className="th text-right">After</th>
                <th className="th">Reference</th>
                <th className="th">Remarks</th>
                <th className="th">Recorded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={12} className="p-10 text-center text-sm text-gray-500">
                    No transactions.
                  </td>
                </tr>
              )}
              {data.rows.map((t) => (
                <tr key={t.id} className="hover:bg-gray-50/70">
                  <td className="td whitespace-nowrap">{formatDay(t.txnDate)}</td>
                  <td className="td">
                    <Badge tone={TONE[t.type]}>{STOCK_TXN_LABEL[t.type]}</Badge>
                  </td>
                  <td className="td">
                    <Link href={`/inventory/transactions?stockItemId=${t.stockItemId}`} className="font-medium hover:text-brand">
                      {t.stockItem.colour.name}
                    </Link>
                    <div className="text-xs text-gray-500">
                      {t.stockItem.colour.series.name}
                      {t.stockItem.colour.code ? ` · ${t.stockItem.colour.code}` : ""}
                    </div>
                  </td>
                  <td className="td">{t.stockItem.size.value}</td>
                  <td className="td">{t.stockItem.thickness.value}</td>
                  <td className="td">{t.stockItem.finish.value}</td>
                  <td className={`td num font-semibold ${t.delta < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {t.delta > 0 ? "+" : "−"}
                    {t.quantity.toLocaleString("en-IN")}
                  </td>
                  <td className="td num text-gray-500">{t.balanceBefore.toLocaleString("en-IN")}</td>
                  <td className="td num">{t.balanceAfter.toLocaleString("en-IN")}</td>
                  <td className="td whitespace-nowrap text-xs">
                    {t.request && (
                      <Link href={`/requests/${t.request.id}`} className="block text-brand hover:underline">
                        {t.request.requestNo}
                      </Link>
                    )}
                    {t.dispatch && (
                      <Link href={`/dispatches?q=${encodeURIComponent(t.dispatch.dispatchNo)}`} className="block text-gray-600 hover:text-brand hover:underline">
                        {t.dispatch.dispatchNo}
                      </Link>
                    )}
                    {t.stockEntry && (
                      <span className="block text-gray-600">
                        {t.stockEntry.entryNo} · {STOCK_ENTRY_KIND_LABEL[t.stockEntry.kind]}
                        {t.stockEntry.reference ? ` · ${t.stockEntry.reference}` : ""}
                      </span>
                    )}
                  </td>
                  <td className="td max-w-xs text-xs text-gray-600">{t.remarks ?? "—"}</td>
                  <td className="td whitespace-nowrap text-xs text-gray-500">{formatDateTime(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} />
      </div>
    </>
  );
}

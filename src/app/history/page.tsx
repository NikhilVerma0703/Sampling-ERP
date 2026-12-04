import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Download, History as HistoryIcon, Truck } from "lucide-react";
import { HistorySearchForm } from "@/components/history/HistorySearchForm";
import { SectionTabs } from "@/components/layout/SectionTabs";
import { Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui/basics";
import { Pagination } from "@/components/ui/ListControls";
import { formatDay } from "@/lib/domain/dates";
import { transportSummary } from "@/lib/domain/transport";
import { historyNameSuggestions, historyParams, searchHistory, type HistoryParams, type HistoryRequest } from "@/lib/server/history";
import { param } from "@/lib/utils";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Request History" };
export const dynamic = "force-dynamic";

const n = (x: number) => x.toLocaleString("en-IN");

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const p = historyParams((k) => param(sp, k));
  const [data, names] = await Promise.all([searchHistory(p), historyNameSuggestions()]);
  const filters = { customer: p.customer, salesperson: p.salesperson, from: p.from, to: p.to, status: p.status, transport: p.transport };
  const qs = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => !!e[1])).toString();
  const searching = !!qs;

  return (
    <>
      <PageHeader
        title="Request History / Search"
        description="Find every sample request ever recorded by customer or salesperson — pending, completed and dispatched — with each colour line, what was issued and how it was sent."
        actions={
          data.total > 0 ? (
            <a href={`/api/export/history${qs ? `?${qs}` : ""}`} className="btn-secondary">
              <Download className="h-4 w-4" /> Export Excel
            </a>
          ) : null
        }
      />
      <SectionTabs section="requests" />
      <HistorySearchForm key={qs} initial={p} customers={names.customers} salespersons={names.salespersons} />

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm">
        <span className="font-medium text-gray-900">{searching ? describeSearch(p) : "All requests, newest first"}</span>
        <Total label="Requests" value={data.totals.requests} />
        <Total label="Colour lines" value={data.totals.lines} />
        <Total label="Pieces requested" value={data.totals.requested} />
        <Total label="Issued" value={data.totals.issued} />
        <Total label="Remaining" value={data.totals.remaining} tone={data.totals.remaining > 0 ? "amber" : undefined} />
      </div>

      {data.requests.length === 0 ? (
        <div className="card mt-4">
          <EmptyState
            icon={<HistoryIcon className="h-6 w-6" />}
            title={searching ? "No requests match this search" : "No requests recorded yet"}
            description={searching ? "Try part of the name, a wider date range, or clear the status filter." : "Requests appear here as soon as they are entered on the form or imported from Excel."}
          />
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {data.requests.map((r) => (
            <RequestCard key={r.id} r={r} p={p} />
          ))}
          <div className="card">
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} />
          </div>
        </div>
      )}
    </>
  );
}

function describeSearch(p: HistoryParams) {
  const parts: string[] = [];
  if (p.customer) parts.push(`customer “${p.customer}”`);
  if (p.salesperson) parts.push(`salesperson “${p.salesperson}”`);
  if (p.from || p.to) parts.push(`dated ${p.from ? formatDay(p.from) : "…"} – ${p.to ? formatDay(p.to) : "…"}`);
  return parts.length ? `Requests for ${parts.join(", ")}` : "Filtered requests";
}

function Total({ label, value, tone }: { label: string; value: number; tone?: "amber" }) {
  return (
    <span className="text-gray-500">
      {label} <span className={cn("font-semibold tabular-nums", tone === "amber" ? "text-amber-700" : "text-gray-900")}>{n(value)}</span>
    </span>
  );
}

/** Marks the searched text inside a name. */
function Mark({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-amber-100 px-0.5 text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

function RequestCard({ r, p }: { r: HistoryRequest; p: HistoryParams }) {
  const requested = r.items.reduce((s, i) => s + i.quantity, 0);
  const issued = r.items.reduce((s, i) => s + i.issuedQty, 0);
  const transport = transportSummary(r);
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-gray-100 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/requests/${r.id}`} className="font-semibold text-brand hover:underline">
              {r.requestNo}
            </Link>
            <span className="text-sm text-gray-500">{formatDay(r.requestDate)}</span>
            <StatusBadge status={r.status} other={r.statusOther} />
            <Badge tone="gray">{r.source === "UPLOAD" ? "Excel upload" : "Request form"}</Badge>
          </div>
          <div className="mt-1 text-sm">
            <span className="text-gray-500">Customer </span>
            <Link href={`/history?customer=${encodeURIComponent(r.customerName)}`} className="font-medium text-gray-900 hover:text-brand hover:underline">
              <Mark text={r.customerName} q={p.customer} />
            </Link>
            <span className="text-gray-500"> · Salesperson </span>
            <Link href={`/history?salesperson=${encodeURIComponent(r.salesperson)}`} className="font-medium text-gray-900 hover:text-brand hover:underline">
              <Mark text={r.salesperson} q={p.salesperson} />
            </Link>
          </div>
        </div>
        <div className="text-sm">
          <div className="text-xs text-gray-500">Mode of transport</div>
          <div className="flex items-center gap-1.5">
            {transport !== "—" && <Truck className="h-3.5 w-3.5 text-gray-400" />}
            {transport}
          </div>
          {r.dispatches.length > 0 && (
            <div className="text-xs text-gray-500">
              {r.dispatches.map((d) => `${d.dispatchNo} (${formatDay(d.dispatchDate)})`).join(", ")}
            </div>
          )}
        </div>
        <div className="ml-auto text-right text-sm">
          <div className="text-xs text-gray-500">Issued / requested</div>
          <div className="font-semibold tabular-nums">
            {n(issued)} / {n(requested)} pcs
          </div>
          <Link href={`/requests/${r.id}`} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
            Full details <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        {r.remarks && <p className="w-full text-xs text-gray-600">Remarks: {r.remarks}</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-100 text-sm">
          <thead>
            <tr>
              <th className="th">#</th>
              <th className="th">Colour Name</th>
              <th className="th">Series · Code</th>
              <th className="th">Size</th>
              <th className="th">Thickness</th>
              <th className="th">Finish</th>
              <th className="th text-right">Requested</th>
              <th className="th text-right">Issued</th>
              <th className="th text-right">Remaining</th>
              <th className="th">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {r.items.map((i) => (
              <tr key={i.id}>
                <td className="td text-xs text-gray-400">{i.lineNo}</td>
                <td className="td font-medium">
                  {i.colourName}
                  {i.recordedAs && <div className="text-[11px] font-normal text-amber-700">Recorded as {i.recordedAs}</div>}
                </td>
                <td className="td text-xs text-gray-500">
                  {i.seriesName}
                  {i.colourCode ? ` · ${i.colourCode}` : ""}
                </td>
                <td className="td">{i.size}</td>
                <td className="td">{i.thickness}</td>
                <td className="td">{i.finish}</td>
                <td className="td num font-medium">{n(i.quantity)}</td>
                <td className={cn("td num", i.issuedQty ? "" : "text-gray-300")}>{n(i.issuedQty)}</td>
                <td className={cn("td num", i.remaining > 0 ? "text-amber-700" : "text-gray-300")}>{n(i.remaining)}</td>
                <td className="td text-xs text-gray-500">{i.remarks ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

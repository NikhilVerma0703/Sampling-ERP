import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText, Truck } from "lucide-react";
import { Badge, EmptyState, PageHeader, StatusBadge } from "@/components/ui/basics";
import { ClearFilters, DateFilter, FilterSelect, Pagination, SearchBox } from "@/components/ui/ListControls";
import { TRANSPORT_MODE_LABEL } from "@/lib/domain/constants";
import { formatDateTime, formatDay } from "@/lib/domain/dates";
import { transportDetail } from "@/lib/domain/transport";
import { dispatchParams, listDispatches, TRANSPORT_NOT_RECORDED, type DispatchRow } from "@/lib/server/dispatches";
import { param } from "@/lib/utils";

export const metadata: Metadata = { title: "Dispatch Tracking" };
export const dynamic = "force-dynamic";

const FILTER_KEYS = ["q", "transport", "from", "to"];
const n = (x: number) => x.toLocaleString("en-IN");
/** Lines shown per dispatch before "+N more". */
const SHOWN_LINES = 3;

export default async function DispatchesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const p = dispatchParams((k) => param(sp, k));
  const data = await listDispatches(p);
  const qs = new URLSearchParams(FILTER_KEYS.flatMap((k) => (p[k as keyof typeof p] ? [[k, String(p[k as keyof typeof p])]] : []))).toString();
  const filtered = !!qs;

  return (
    <>
      <PageHeader
        title="Dispatch Tracking"
        description="Every dispatch recorded against a request, newest first — what was sent, to whom, and how (courier tracking number, person carrying it, container or other). Dispatches are recorded on the request's page, where the stock is deducted."
        actions={
          data.total > 0 ? (
            <a href={`/api/export/dispatches${qs ? `?${qs}` : ""}`} className="btn-secondary">
              <Download className="h-4 w-4" /> Export Excel
            </a>
          ) : null
        }
      />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
          <SearchBox placeholder="DS / SR no., customer, salesperson, tracking no., person…" />
          <FilterSelect
            paramKey="transport"
            placeholder="All transport"
            options={[
              ...Object.entries(TRANSPORT_MODE_LABEL).map(([value, label]) => ({ value, label })),
              { value: TRANSPORT_NOT_RECORDED, label: "Not recorded" },
            ]}
          />
          <DateFilter paramKey="from" label="From" />
          <DateFilter paramKey="to" label="To" />
          <ClearFilters keys={FILTER_KEYS} />
          <div className="ml-auto flex gap-5 text-sm text-gray-500">
            <span>
              Dispatches <b className="tabular-nums text-gray-900">{n(data.total)}</b>
            </span>
            <span>
              Pieces sent <b className="tabular-nums text-gray-900">{n(data.pieces)}</b>
            </span>
          </div>
        </div>

        {data.rows.length === 0 ? (
          <EmptyState
            icon={<Truck className="h-6 w-6" />}
            title={filtered ? "No dispatches match these filters" : "No dispatches recorded yet"}
            description={
              filtered
                ? "Try part of the number or name, a wider date range, or another transport mode."
                : "Open a request and use “Record dispatch” when samples leave; each dispatch then appears here."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100">
              <thead>
                <tr>
                  <th className="th">Dispatch</th>
                  <th className="th">Request</th>
                  <th className="th">Customer / Salesperson</th>
                  <th className="th">Transport</th>
                  <th className="th">Tracking No. / Person</th>
                  <th className="th">Contents</th>
                  <th className="th text-right">Pieces</th>
                  <th className="th">Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {data.rows.map((d) => (
                  <DispatchRowView key={d.id} d={d} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} />
      </div>
    </>
  );
}

function DispatchRowView({ d }: { d: DispatchRow }) {
  const detail = transportDetail(d);
  const more = d.lines.length - SHOWN_LINES;
  return (
    <tr className="align-top hover:bg-gray-50/70">
      <td className="td whitespace-nowrap">
        <div className="font-medium text-gray-900">{d.dispatchNo}</div>
        <div className="text-xs text-gray-500">{formatDay(d.dispatchDate)}</div>
      </td>
      <td className="td whitespace-nowrap">
        <Link href={`/requests/${d.request.id}`} className="font-medium text-brand hover:underline">
          {d.request.requestNo}
        </Link>
        <div className="mt-1">
          <StatusBadge status={d.request.status} other={d.request.statusOther} />
        </div>
      </td>
      <td className="td">
        <div className="font-medium text-gray-900">{d.request.customerName}</div>
        <div className="text-xs text-gray-500">{d.request.salesperson}</div>
      </td>
      <td className="td whitespace-nowrap">
        {d.transportMode ? <Badge tone="blue">{TRANSPORT_MODE_LABEL[d.transportMode]}</Badge> : <span className="text-xs text-gray-400">Not recorded</span>}
      </td>
      <td className="td whitespace-nowrap text-sm">{detail ?? <span className="text-gray-400">—</span>}</td>
      <td className="td min-w-72 text-xs text-gray-700">
        <ul className="space-y-0.5">
          {d.lines.slice(0, SHOWN_LINES).map((l) => (
            <li key={l.lineNo}>
              <span className="font-medium text-gray-900">{l.colourName}</span> · {l.size} · {l.thickness} · {l.finish}{" "}
              <span className="tabular-nums text-gray-500">× {n(l.quantity)}</span>
            </li>
          ))}
          {more > 0 && (
            <li>
              <Link href={`/requests/${d.request.id}`} className="text-brand hover:underline">
                +{more} more line{more === 1 ? "" : "s"}
              </Link>
            </li>
          )}
        </ul>
        {d.remarks && <p className="mt-1 max-w-xs text-gray-500">“{d.remarks}”</p>}
      </td>
      <td className="td num font-semibold">{n(d.pieces)}</td>
      <td className="td whitespace-nowrap">
        <a href={`/api/dispatches/${d.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand hover:underline" title={`Recorded ${formatDateTime(d.createdAt)}`}>
          <FileText className="h-4 w-4" /> PDF
        </a>
      </td>
    </tr>
  );
}

import Link from "next/link";
import { AlertTriangle, Boxes, ClipboardList, PackageX, Truck, Upload } from "lucide-react";
import { RequestsChart } from "@/components/dashboard/RequestsChart";
import { Badge, Card, PageHeader, StatCard } from "@/components/ui/basics";
import { STOCK_TXN_LABEL } from "@/lib/domain/constants";
import { formatDateTime } from "@/lib/domain/dates";
import { getDashboard } from "@/lib/server/dashboard";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const d = await getDashboard();
  const n = (x: number) => x.toLocaleString("en-IN");
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Live view of sample requests and sample stock."
        actions={
          <Link href="/uploads" className="btn-primary">
            <Upload className="h-4 w-4" /> Upload requests
          </Link>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pending requests" value={n(d.requests.pending)} hint={`${n(d.requests.other)} with other status`} icon={<ClipboardList className="h-5 w-5" />} tone="amber" href="/requests?status=PENDING" />
        <StatCard
          label="Open lines with shortage"
          value={n(d.openLines.partial + d.openLines.unavailable)}
          hint={`${n(d.openLines.shortageQty)} pcs short of ${n(d.openLines.outstandingQty)} still to issue`}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="red"
          href="/requests?availability=SHORT"
        />
        <StatCard label="Dispatched" value={n(d.requests.dispatched)} hint={`${n(d.requests.completed)} completed · ${n(d.requests.total)} total`} icon={<Truck className="h-5 w-5" />} tone="blue" href="/requests?status=DISPATCHED" />
        <StatCard label="Pieces in stock" value={n(d.stock.pieces)} hint={`${n(d.stock.combinations)} combinations · ${n(d.stock.zero)} at zero · ${n(d.stock.low)} low`} icon={<Boxes className="h-5 w-5" />} tone="green" href="/inventory" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Requests per week" className="lg:col-span-2">
          <RequestsChart data={d.perWeek} />
        </Card>
        <Card title="Open request lines">
          <div className="space-y-3 text-sm">
            <Bar label="Fully available" value={d.openLines.available} total={d.openLines.total} color="bg-emerald-500" />
            <Bar label="Partially available" value={d.openLines.partial} total={d.openLines.total} color="bg-amber-500" />
            <Bar label="Not available" value={d.openLines.unavailable} total={d.openLines.total} color="bg-red-500" />
            <p className="pt-1 text-xs text-gray-500">Lines on Pending / Other requests that still have pieces to issue.</p>
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card title="Biggest shortages vs open requests" className="lg:col-span-1" actions={<Link href="/inventory?stock=short" className="text-xs text-brand hover:underline">All</Link>}>
          {d.shortages.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <PackageX className="h-4 w-4" /> No shortages against open requests.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {d.shortages.map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate" title={s.label}>
                    {s.label}
                  </span>
                  <span className="shrink-0 text-right text-xs">
                    <span className="font-semibold text-red-600">−{n(s.short)}</span>
                    <span className="block text-gray-400">
                      need {n(s.need)} · have {n(s.have)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent stock movements" className="lg:col-span-1" actions={<Link href="/inventory/transactions" className="text-xs text-brand hover:underline">All</Link>}>
          {d.recentTxns.length === 0 ? (
            <p className="text-sm text-gray-500">No stock movements yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {d.recentTxns.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{t.stockItem.colour.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {t.stockItem.size.value} · {t.stockItem.thickness.value} · {t.stockItem.finish.value} · {STOCK_TXN_LABEL[t.type]}
                      {t.request ? ` · ${t.request.requestNo}` : ""}
                    </span>
                  </span>
                  <span className={`shrink-0 font-semibold tabular-nums ${t.delta < 0 ? "text-red-600" : "text-emerald-700"}`}>
                    {t.delta > 0 ? "+" : "−"}
                    {n(t.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent uploads" className="lg:col-span-1" actions={<Link href="/uploads/history" className="text-xs text-brand hover:underline">All</Link>}>
          {d.recentUploads.length === 0 ? (
            <p className="text-sm text-gray-500">No request files uploaded yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {d.recentUploads.map((u) => (
                <li key={u.id} className="py-2">
                  <Link href={`/uploads/history/${u.id}`} className="block truncate font-medium hover:text-brand">
                    {u.fileName}
                  </Link>
                  <span className="text-xs text-gray-500">
                    {formatDateTime(u.createdAt)} · <Badge tone="gray">{u.requestCount} req</Badge> {u.importedRows} lines
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Bar({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-gray-600">{label}</span>
        <span className="font-medium tabular-nums">
          {value} <span className="text-gray-400">({pct}%)</span>
        </span>
      </div>
      <div className="h-2 rounded-full bg-gray-100">
        <div className={`h-2 rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

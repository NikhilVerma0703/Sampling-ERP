"use client";

// The four MIS charts. Each sits in a ChartCard that can switch to a table of
// the same numbers (so no value is reachable only by hovering).
//
// Colours were checked for colour-blind separation: requested = blue,
// issued = orange; request status = amber / blue / green / violet in that
// order (the same hues as the status badges elsewhere in the ERP). Every
// multi-series chart has a legend, and labels use text colours, not series
// colours.

import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useQueryUpdater } from "@/components/ui/ListControls";
import { REQUEST_STATUS_LABEL, type RequestStatusName } from "@/lib/domain/constants";
import { GRANULARITY_LABEL, bucketLabels, sharePct, type Granularity } from "@/lib/domain/mis";
import { cn } from "@/lib/utils";

const COLOR = { requested: "#257de0", issued: "#f47230", grid: "#e7e7e7", tick: "#666666" };
// null = Live Status not set yet (shown only when there are any, in neutral grey).
const STATUS_ORDER: (RequestStatusName | null)[] = [null, "PENDING", "DISPATCHED", "COMPLETED", "OTHER"];
const STATUS_COLOR: Record<RequestStatusName, { fill: string; ink: string }> = {
  PENDING: { fill: "#f2a600", ink: "#0b0b0b" },
  DISPATCHED: { fill: "#257de0", ink: "#ffffff" },
  COMPLETED: { fill: "#008a17", ink: "#ffffff" },
  OTHER: { fill: "#6a4ce2", ink: "#ffffff" },
};
const NOT_SET_COLOR = { fill: "#b4b4b4", ink: "#0b0b0b" };
const statusColor = (s: RequestStatusName | null) => (s ? STATUS_COLOR[s] : NOT_SET_COLOR);
const statusName = (s: RequestStatusName | null) => (s ? REQUEST_STATUS_LABEL[s] : "Not set");

const n = (x: number) => x.toLocaleString("en-IN");
const tick = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 100) / 10}K` : n(v));
const axis = { tick: { fontSize: 11, fill: COLOR.tick }, axisLine: false, tickLine: false } as const;

type TableSpec = { columns: { label: string; numeric?: boolean }[]; rows: (string | number)[][] };

// ─────────────────────────────── Frame ───────────────────────────────

export function ChartCard({ title, subtitle, actions, table, children, footer }: { title: string; subtitle?: string; actions?: React.ReactNode; table: TableSpec; children: React.ReactNode; footer?: React.ReactNode }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <section className="card flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view === "chart" && actions}
          <Segmented
            label={`${title}: view`}
            value={view}
            onChange={(v) => setView(v as "chart" | "table")}
            options={[
              { value: "chart", label: "Chart" },
              { value: "table", label: "Table" },
            ]}
          />
        </div>
      </div>
      <div className="flex-1 p-4">{view === "chart" ? children : <DataView table={table} />}</div>
      {footer && <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">{footer}</div>}
    </section>
  );
}

export function Segmented({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-gray-200 bg-gray-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("rounded px-2 py-0.5 text-xs font-medium transition", value === o.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function DataView({ table }: { table: TableSpec }) {
  if (table.rows.length === 0) return <Empty text="No data for these filters." />;
  return (
    <div className="max-h-80 overflow-auto">
      <table className="min-w-full divide-y divide-gray-100 text-sm">
        <thead className="sticky top-0 bg-white">
          <tr>
            {table.columns.map((c) => (
              <th key={c.label} className={cn("th", c.numeric && "text-right")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className={cn("td", table.columns[j]?.numeric && "num")}>
                  {typeof v === "number" ? n(v) : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="grid h-56 place-items-center text-sm text-gray-400">{text}</div>;
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-md border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-gray-900">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-gray-600">
            {r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="font-medium tabular-nums text-gray-900">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Recharts tooltip content for one hovered datum. */
function tip<T>(render: (d: T) => React.ReactNode) {
  return function TipContent({ active, payload }: { active?: boolean; payload?: { payload?: unknown }[] }) {
    const d = payload?.[0]?.payload;
    return active && d ? render(d as T) : null;
  };
}

// ─────────────────────────── 1. Request trends ───────────────────────────

type TrendPoint = { bucket: string; requests: number; requested: number; issued: number };

export function TrendChart({ points, granularity, adjusted }: { points: TrendPoint[]; granularity: Granularity; adjusted: boolean }) {
  const { update } = useQueryUpdater();
  // Sample demand (pieces) or request volume (number of requests): one unit per chart, never two axes.
  const [metric, setMetric] = useState<"pieces" | "requests">("pieces");
  const data = points.map((p) => ({ ...p, ...bucketLabels(p.bucket, granularity) }));
  const any = points.some((p) => p.requests > 0);
  const totalReq = points.reduce((s, p) => s + p.requests, 0);
  const per = granularity === "day" ? "day" : granularity;
  return (
    <ChartCard
      title="Request trends"
      subtitle={`${metric === "pieces" ? "Pieces requested and issued" : "Requests received"} per ${per}, by request date · ${n(totalReq)} request${totalReq === 1 ? "" : "s"}`}
      actions={
        <>
          <Segmented
            label="Trend period"
            value={granularity}
            onChange={(g) => update({ g })}
            options={(["day", "week", "month"] as const).map((g) => ({ value: g, label: GRANULARITY_LABEL[g] }))}
          />
          <Segmented
            label="Trend metric"
            value={metric}
            onChange={(v) => setMetric(v as "pieces" | "requests")}
            options={[
              { value: "pieces", label: "Pieces" },
              { value: "requests", label: "Requests" },
            ]}
          />
        </>
      }
      table={{
        columns: [{ label: granularity === "day" ? "Day" : granularity === "week" ? "Week starting" : "Month" }, { label: "Requests", numeric: true }, { label: "Requested (pcs)", numeric: true }, { label: "Issued (pcs)", numeric: true }],
        rows: data.filter((d) => d.requests > 0).map((d) => [d.long, d.requests, d.requested, d.issued]),
      }}
      footer={adjusted ? "Too many days for daily bars in this period, so the chart is grouped more coarsely." : undefined}
    >
      {!any ? (
        <Empty text="No requests in this period" />
      ) : (
        <>
          {metric === "pieces" && <Legend items={[{ label: "Requested (pcs)", color: COLOR.requested }, { label: "Issued (pcs)", color: COLOR.issued }]} />}
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 4, right: 4, left: -12, bottom: 0 }} barGap={2} barCategoryGap="20%">
                <CartesianGrid vertical={false} stroke={COLOR.grid} />
                <XAxis dataKey="short" {...axis} minTickGap={8} />
                <YAxis allowDecimals={false} tickFormatter={tick} {...axis} />
                <Tooltip
                  cursor={{ fill: "#eef5f7" }}
                  content={tip<(typeof data)[number]>((d) => (
                    <TipBox
                      title={d.long}
                      rows={[
                        { label: "Requests", value: n(d.requests), color: metric === "requests" ? COLOR.requested : undefined },
                        { label: "Requested", value: `${n(d.requested)} pcs`, color: metric === "pieces" ? COLOR.requested : undefined },
                        { label: "Issued", value: `${n(d.issued)} pcs`, color: metric === "pieces" ? COLOR.issued : undefined },
                      ]}
                    />
                  ))}
                />
                {metric === "pieces" ? (
                  [
                    <Bar key="r" dataKey="requested" name="Requested (pcs)" fill={COLOR.requested} radius={[4, 4, 0, 0]} maxBarSize={24} />,
                    <Bar key="i" dataKey="issued" name="Issued (pcs)" fill={COLOR.issued} radius={[4, 4, 0, 0]} maxBarSize={24} />,
                  ]
                ) : (
                  <Bar dataKey="requests" name="Requests" fill={COLOR.requested} radius={[4, 4, 0, 0]} maxBarSize={32} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartCard>
  );
}

// ─────────────────────────── 2. Most requested colours ───────────────────────────

type ColourDemand = { id: string; name: string; code: string | null; series: string; requests: number; requested: number; issued: number };

export function TopColoursChart({ colours, reportHref }: { colours: ColourDemand[]; reportHref: string }) {
  const data = colours.map((c) => ({ ...c, label: `${c.name}${c.code ? ` (${c.code})` : ""}` }));
  return (
    <ChartCard
      title="Most requested colours"
      subtitle="Top 10 by pieces requested"
      table={{
        columns: [{ label: "Colour" }, { label: "Series" }, { label: "Requests", numeric: true }, { label: "Requested (pcs)", numeric: true }, { label: "Issued (pcs)", numeric: true }],
        rows: data.map((c) => [c.label, c.series, c.requests, c.requested, c.issued]),
      }}
      footer={
        <Link href={reportHref} className="text-brand hover:underline">
          Every colour, including the least requested → Colour-wise Analysis
        </Link>
      }
    >
      {data.length === 0 ? (
        <Empty text="No colours requested in this period" />
      ) : (
        <div style={{ height: data.length * 30 + 16 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid horizontal={false} stroke={COLOR.grid} />
              <XAxis type="number" allowDecimals={false} tickFormatter={tick} {...axis} hide />
              <YAxis type="category" dataKey="label" width={170} {...axis} tick={{ fontSize: 11, fill: "#374151" }} tickFormatter={(v: string) => (v.length > 26 ? `${v.slice(0, 25)}…` : v)} />
              <Tooltip
                cursor={{ fill: "#eef5f7" }}
                content={tip<(typeof data)[number]>((d) => (
                  <TipBox
                    title={`${d.label} · ${d.series}`}
                    rows={[
                      { label: "Requested", value: `${n(d.requested)} pcs`, color: COLOR.requested },
                      { label: "Issued", value: `${n(d.issued)} pcs` },
                      { label: "Requests", value: n(d.requests) },
                    ]}
                  />
                ))}
              />
              <Bar dataKey="requested" name="Requested (pcs)" fill={COLOR.requested} radius={[0, 4, 4, 0]} maxBarSize={18}>
                <LabelList dataKey="requested" position="right" formatter={(v: number) => n(v)} style={{ fontSize: 11, fill: "#374151" }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

// ─────────────────────────── 3. Salesperson performance ───────────────────────────

type Salesperson = { name: string; requests: number; requested: number; issued: number };

export function SalespersonChart({ people, reportHref }: { people: Salesperson[]; reportHref: string }) {
  const [metric, setMetric] = useState<"pieces" | "requests">("pieces");
  const top = [...people].sort((a, b) => (metric === "requests" ? b.requests - a.requests || b.requested - a.requested : b.requested - a.requested || b.issued - a.issued)).slice(0, 10);
  const more = people.length - top.length;
  return (
    <ChartCard
      title="Salesperson performance"
      subtitle={metric === "pieces" ? "Pieces requested and issued, top 10" : "Requests received, top 10"}
      actions={
        <Segmented
          label="Salesperson metric"
          value={metric}
          onChange={(v) => setMetric(v as "pieces" | "requests")}
          options={[
            { value: "pieces", label: "Pieces" },
            { value: "requests", label: "Requests" },
          ]}
        />
      }
      table={{
        columns: [{ label: "Salesperson" }, { label: "Requests", numeric: true }, { label: "Requested (pcs)", numeric: true }, { label: "Issued (pcs)", numeric: true }],
        rows: [...people].sort((a, b) => b.requested - a.requested).map((p) => [p.name, p.requests, p.requested, p.issued]),
      }}
      footer={
        <Link href={reportHref} className="text-brand hover:underline">
          {more > 0 ? `${more} more salesperson${more === 1 ? "" : "s"} · ` : ""}Customers served, open and dispatched requests → Salesperson-wise Analysis
        </Link>
      }
    >
      {top.length === 0 ? (
        <Empty text="No requests in this period" />
      ) : (
        <>
          {metric === "pieces" && <Legend items={[{ label: "Requested (pcs)", color: COLOR.requested }, { label: "Issued (pcs)", color: COLOR.issued }]} />}
          <div style={{ height: top.length * (metric === "pieces" ? 40 : 30) + 16 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={top} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
                <CartesianGrid horizontal={false} stroke={COLOR.grid} />
                <XAxis type="number" allowDecimals={false} tickFormatter={tick} {...axis} hide />
                <YAxis type="category" dataKey="name" width={130} {...axis} tick={{ fontSize: 11, fill: "#374151" }} tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)} />
                <Tooltip
                  cursor={{ fill: "#eef5f7" }}
                  content={tip<Salesperson>((d) => (
                    <TipBox
                      title={d.name}
                      rows={[
                        { label: "Requests", value: n(d.requests) },
                        { label: "Requested", value: `${n(d.requested)} pcs`, color: metric === "pieces" ? COLOR.requested : undefined },
                        { label: "Issued", value: `${n(d.issued)} pcs`, color: metric === "pieces" ? COLOR.issued : undefined },
                      ]}
                    />
                  ))}
                />
                {metric === "pieces" ? (
                  [
                    <Bar key="r" dataKey="requested" name="Requested (pcs)" fill={COLOR.requested} radius={[0, 4, 4, 0]} maxBarSize={14} />,
                    <Bar key="i" dataKey="issued" name="Issued (pcs)" fill={COLOR.issued} radius={[0, 4, 4, 0]} maxBarSize={14} />,
                  ]
                ) : (
                  <Bar dataKey="requests" name="Requests" fill={COLOR.requested} radius={[0, 4, 4, 0]} maxBarSize={18}>
                    <LabelList dataKey="requests" position="right" formatter={(v: number) => n(v)} style={{ fontSize: 11, fill: "#374151" }} />
                  </Bar>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartCard>
  );
}

// ─────────────────────────── 4. Request status distribution ───────────────────────────

export function StatusDistribution({ statuses }: { statuses: { status: RequestStatusName | null; requests: number }[] }) {
  const total = statuses.reduce((s, x) => s + x.requests, 0);
  const shown = STATUS_ORDER.map((s) => ({ status: s, requests: statuses.find((x) => x.status === s)?.requests ?? 0 })).filter((s) => (s.status !== "OTHER" && s.status !== null) || s.requests > 0);
  return (
    <ChartCard
      title="Request status distribution"
      subtitle={`Requests by live status · ${n(total)} request${total === 1 ? "" : "s"}`}
      table={{
        columns: [{ label: "Status" }, { label: "Requests", numeric: true }, { label: "Share", numeric: true }],
        rows: shown.map((s) => [statusName(s.status), s.requests, `${sharePct(s.requests, total)}%`]),
      }}
    >
      {total === 0 ? (
        <Empty text="No requests in this period" />
      ) : (
        <div className="flex h-full flex-col justify-center gap-5 py-2">
          <div className="flex h-7 w-full gap-0.5" role="img" aria-label={shown.map((s) => `${statusName(s.status)} ${s.requests} (${sharePct(s.requests, total)}%)`).join(", ")}>
            {shown
              .filter((s) => s.requests > 0)
              .map((s) => {
                const pct = sharePct(s.requests, total);
                return (
                  <div
                    key={s.status ?? "none"}
                    className="group relative flex h-7 min-w-[3px] items-center rounded px-2 text-xs font-semibold"
                    style={{ width: `${(s.requests / total) * 100}%`, background: statusColor(s.status).fill, color: statusColor(s.status).ink }}
                    title={`${statusName(s.status)}: ${n(s.requests)} request${s.requests === 1 ? "" : "s"} (${pct}%)`}
                  >
                    {/* The share is printed inside only when the block is wide enough for it. */}
                    {pct >= 12 && <span className="truncate">{pct}%</span>}
                  </div>
                );
              })}
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {shown.map((s) => (
              <li key={s.status ?? "none"} className="flex items-center justify-between gap-3 rounded-md border border-gray-100 px-3 py-2">
                <span className="flex items-center gap-2 text-sm text-gray-700">
                  <span className="h-3 w-3 rounded-sm" style={{ background: statusColor(s.status).fill }} aria-hidden />
                  {statusName(s.status)}
                </span>
                <span className="text-sm">
                  <span className="font-semibold tabular-nums text-gray-900">{n(s.requests)}</span>
                  <span className="ml-1.5 text-xs text-gray-500">{sharePct(s.requests, total)}%</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartCard>
  );
}

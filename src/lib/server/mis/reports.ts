// Loaders for the MIS analytical reports. Each returns plain rows for the
// columns defined in lib/domain/mis-reports.ts, plus a short summary. The
// report screen and the Excel / PDF exports call the same loader.

import { Prisma } from "@prisma/client";
import { dbDateToIso } from "@/lib/domain/dates";
import { formatPct, fulfilmentRate, type MisFilters } from "@/lib/domain/mis";
import { MIS_REPORTS, optionValue, type ReportKey } from "@/lib/domain/mis-reports";
import type { ReportRow } from "@/lib/domain/report-table";
import { prisma } from "../db";
import { scopeTotals, type ScopeTotals } from "./dashboard";
import { LINES_FROM, PENDING_QTY, colourScope, displayNames, lineScope } from "./scope";

export type ReportSummaryItem = { label: string; value: string; hint?: string };
export type ReportData = { rows: ReportRow[]; summary: ReportSummaryItem[]; truncated?: boolean };

const MAX_ROWS = 5000;
const n = (v: unknown) => Number(v ?? 0);
const iso = (d: Date | null) => (d ? dbDateToIso(d) : null);
const qty = (x: number) => x.toLocaleString("en-IN");
const colourName = (name: string | null, code: string | null) => (name ? `${name}${code ? ` (${code})` : ""}` : null);

/** Lines in scope, with the columns the reports group by. */
const scopedLines = (f: MisFilters) => Prisma.sql`
  l AS (
    SELECT i.request_id, i.colour_id, i.quantity, i.issued_qty, ${PENDING_QTY} AS pending,
           r.status, r.request_date, r.customer_name, r.salesperson, c.series_id
    ${LINES_FROM}
    WHERE ${lineScope(f)}
  )`;

/** The four demand columns every request-side report shares. */
function demand(r: { requested: unknown; issued: unknown; pending: unknown }, total: number) {
  const requested = n(r.requested);
  const issued = n(r.issued);
  // Share is kept unrounded so the column totals exactly 100%; screens and exports round it for display.
  return { requested, issued, pending: n(r.pending), fulfilment: fulfilmentRate(requested, issued), share: total ? (requested / total) * 100 : 0 };
}

const totalsSummary = (t: ScopeTotals): ReportSummaryItem[] => [
  { label: "Requests", value: qty(t.requests), hint: `${qty(t.lines)} colour lines` },
  { label: "Requested", value: `${qty(t.requested)} pcs` },
  { label: "Issued", value: `${qty(t.issued)} pcs`, hint: t.fulfilment == null ? undefined : `${t.fulfilment}% fulfilled` },
  { label: "Pending", value: `${qty(t.pending)} pcs`, hint: t.closedUnissued ? `${qty(t.closedUnissued)} pcs closed without issue` : undefined },
];

/** Rank by pieces requested (ties share the order of requests, then name); rows with no demand get no rank. */
function ranked<T extends ReportRow>(rows: T[], nameKey: string): T[] {
  const sorted = [...rows].sort((a, b) => n(b.requested) - n(a.requested) || n(b.requests) - n(a.requests) || String(a[nameKey]).localeCompare(String(b[nameKey])));
  let rank = 0;
  return sorted.map((r) => ({ ...r, rank: n(r.requested) > 0 ? ++rank : null }));
}

// ─────────────────────────────── Colour-wise ───────────────────────────────

async function colourReport(f: MisFilters, opts: Record<string, string>): Promise<ReportData> {
  const showAll = optionValue(MIS_REPORTS.colours, "show", opts.show) === "all";
  const [totals, rows] = await Promise.all([
    scopeTotals(f),
    prisma.$queryRaw<
      { id: string; name: string; code: string | null; series: string; requests: number; customers: number; lines: number; requested: number; issued: number; pending: number; last_date: Date | null; stock: number }[]
    >`
      WITH ${scopedLines(f)},
      agg AS (
        SELECT colour_id, COUNT(DISTINCT request_id)::int AS requests, COUNT(DISTINCT lower(customer_name))::int AS customers,
               COUNT(*)::int AS lines, SUM(quantity)::int AS requested, SUM(issued_qty)::int AS issued, SUM(pending)::int AS pending,
               MAX(request_date) AS last_date
        FROM l GROUP BY colour_id
      ),
      st AS (SELECT colour_id, SUM(quantity)::int AS stock FROM stock_items GROUP BY colour_id)
      SELECT c.id, c.name, c.code, se.name AS series,
             COALESCE(agg.requests, 0) AS requests, COALESCE(agg.customers, 0) AS customers, COALESCE(agg.lines, 0) AS lines,
             COALESCE(agg.requested, 0) AS requested, COALESCE(agg.issued, 0) AS issued, COALESCE(agg.pending, 0) AS pending,
             agg.last_date, COALESCE(st.stock, 0) AS stock
      FROM colours c
      JOIN series se ON se.id = c.series_id
      LEFT JOIN agg ON agg.colour_id = c.id
      LEFT JOIN st ON st.colour_id = c.id
      WHERE ${colourScope(f)} AND (agg.colour_id IS NOT NULL OR (${showAll}::boolean AND c.status = 'ACTIVE'))
      LIMIT ${MAX_ROWS + 1}`,
  ]);
  const out = ranked(
    rows.slice(0, MAX_ROWS).map((r) => ({
      series: r.series,
      code: r.code,
      colour: r.name,
      requests: r.requests,
      customers: r.customers,
      lines: r.lines,
      ...demand(r, totals.requested),
      stock: r.stock,
      stockHref: `/inventory?q=${encodeURIComponent(r.code ?? r.name)}`,
      lastDate: iso(r.last_date),
    })),
    "colour",
  );
  const requested = out.filter((r) => n(r.requested) > 0);
  const most = requested[0];
  const least = requested[requested.length - 1];
  const label = (r: ReportRow) => `${r.colour}${r.code ? ` (${r.code})` : ""}`;
  return {
    rows: out,
    truncated: rows.length > MAX_ROWS,
    summary: [
      ...totalsSummary(totals),
      { label: "Colours requested", value: qty(requested.length) },
      ...(most ? [{ label: "Most requested", value: label(most), hint: `${qty(n(most.requested))} pcs · ${formatPct(Number(most.share))} of demand` }] : []),
      ...(least && least !== most ? [{ label: "Least requested", value: label(least), hint: `${qty(n(least.requested))} pcs` }] : []),
    ],
  };
}

// ─────────────────────────────── Series-wise ───────────────────────────────

async function seriesReport(f: MisFilters): Promise<ReportData> {
  const [totals, rows] = await Promise.all([
    scopeTotals(f),
    prisma.$queryRaw<
      { name: string; colours: number; colours_requested: number; requests: number; lines: number; requested: number; issued: number; pending: number; stock: number; top_name: string | null; top_code: string | null }[]
    >`
      WITH ${scopedLines(f)},
      agg AS (
        SELECT series_id, COUNT(DISTINCT request_id)::int AS requests, COUNT(DISTINCT colour_id)::int AS colours_requested,
               COUNT(*)::int AS lines, SUM(quantity)::int AS requested, SUM(issued_qty)::int AS issued, SUM(pending)::int AS pending
        FROM l GROUP BY series_id
      ),
      top AS (
        SELECT DISTINCT ON (series_id) series_id, colour_id
        FROM (SELECT series_id, colour_id, SUM(quantity) AS q FROM l GROUP BY series_id, colour_id) x
        ORDER BY series_id, q DESC, colour_id
      ),
      cs AS (SELECT series_id, COUNT(*)::int AS colours FROM colours GROUP BY series_id),
      st AS (SELECT c.series_id, SUM(s.quantity)::int AS stock FROM stock_items s JOIN colours c ON c.id = s.colour_id WHERE ${colourScope(f)} GROUP BY c.series_id)
      SELECT se.name, COALESCE(cs.colours, 0) AS colours, COALESCE(agg.colours_requested, 0) AS colours_requested,
             COALESCE(agg.requests, 0) AS requests, COALESCE(agg.lines, 0) AS lines, COALESCE(agg.requested, 0) AS requested,
             COALESCE(agg.issued, 0) AS issued, COALESCE(agg.pending, 0) AS pending, COALESCE(st.stock, 0) AS stock,
             tc.name AS top_name, tc.code AS top_code
      FROM series se
      LEFT JOIN cs ON cs.series_id = se.id
      LEFT JOIN agg ON agg.series_id = se.id
      LEFT JOIN st ON st.series_id = se.id
      LEFT JOIN top ON top.series_id = se.id
      LEFT JOIN colours tc ON tc.id = top.colour_id
      WHERE (${f.seriesId ?? null}::text IS NULL OR se.id = ${f.seriesId ?? null}::text)
        AND (${f.colourId ?? null}::text IS NULL OR se.id = (SELECT series_id FROM colours WHERE id = ${f.colourId ?? null}::text))`,
  ]);
  const out = rows.map((r) => ({
    series: r.name,
    colours: r.colours,
    coloursRequested: r.colours_requested,
    requests: r.requests,
    lines: r.lines,
    ...demand(r, totals.requested),
    stock: r.stock,
    topColour: colourName(r.top_name, r.top_code),
  }));
  const top = [...out].sort((a, b) => b.requested - a.requested)[0];
  return {
    rows: out,
    summary: [
      ...totalsSummary(totals),
      { label: "Series requested", value: `${qty(out.filter((r) => r.requested > 0).length)} of ${qty(out.length)}` },
      ...(top && top.requested > 0 ? [{ label: "Highest demand", value: top.series, hint: `${qty(top.requested)} pcs · ${formatPct(top.share)} of demand` }] : []),
    ],
  };
}

// ─────────────────────────── Customer / salesperson ───────────────────────────

async function customerReport(f: MisFilters): Promise<ReportData> {
  const [totals, rows] = await Promise.all([
    scopeTotals(f),
    prisma.$queryRaw<
      { name: string; requests: number; open_requests: number; lines: number; requested: number; issued: number; pending: number; colours: number; salespersons: string; first_date: Date; last_date: Date; top_name: string | null; top_code: string | null }[]
    >`
      WITH ${scopedLines(f)}, ${displayNames("cn", "customer_name")}, ${displayNames("sn", "salesperson")},
      agg AS (
        SELECT lower(customer_name) AS k,
               COUNT(DISTINCT request_id)::int AS requests,
               COUNT(DISTINCT request_id) FILTER (WHERE status IS NULL OR status IN ('PENDING', 'OTHER'))::int AS open_requests,
               COUNT(*)::int AS lines, SUM(quantity)::int AS requested, SUM(issued_qty)::int AS issued, SUM(pending)::int AS pending,
               COUNT(DISTINCT colour_id)::int AS colours,
               MIN(request_date) AS first_date, MAX(request_date) AS last_date
        FROM l GROUP BY 1
      ),
      sp AS (
        SELECT x.k, string_agg(sn.name, ', ' ORDER BY sn.name) AS salespersons
        FROM (SELECT DISTINCT lower(customer_name) AS k, lower(salesperson) AS sk FROM l) x JOIN sn ON sn.k = x.sk
        GROUP BY x.k
      ),
      top AS (
        SELECT DISTINCT ON (k) k, colour_id
        FROM (SELECT lower(customer_name) AS k, colour_id, SUM(quantity) AS q FROM l GROUP BY 1, 2) x
        ORDER BY k, q DESC, colour_id
      )
      SELECT agg.*, cn.name, sp.salespersons, tc.name AS top_name, tc.code AS top_code
      FROM agg JOIN cn ON cn.k = agg.k JOIN sp ON sp.k = agg.k
      LEFT JOIN top ON top.k = agg.k LEFT JOIN colours tc ON tc.id = top.colour_id
      ORDER BY agg.requested DESC, agg.requests DESC, cn.name
      LIMIT ${MAX_ROWS + 1}`,
  ]);
  const out = ranked(
    rows.slice(0, MAX_ROWS).map((r) => ({
      customer: r.name,
      historyHref: `/history?customer=${encodeURIComponent(r.name)}`,
      requests: r.requests,
      openRequests: r.open_requests,
      lines: r.lines,
      ...demand(r, totals.requested),
      colours: r.colours,
      topColour: colourName(r.top_name, r.top_code),
      salespersons: r.salespersons,
      firstDate: iso(r.first_date),
      lastDate: iso(r.last_date),
    })),
    "customer",
  );
  const top = out[0];
  return {
    rows: out,
    truncated: rows.length > MAX_ROWS,
    summary: [
      ...totalsSummary(totals),
      { label: "Customers", value: qty(out.length) },
      ...(top && n(top.requested) > 0 ? [{ label: "Highest demand", value: String(top.customer), hint: `${qty(n(top.requested))} pcs · ${formatPct(Number(top.share))} of demand` }] : []),
    ],
  };
}

async function salespersonReport(f: MisFilters): Promise<ReportData> {
  const [totals, rows] = await Promise.all([
    scopeTotals(f),
    prisma.$queryRaw<
      {
        name: string; requests: number; open_requests: number; completed_requests: number; dispatched_requests: number; customers: number;
        lines: number; requested: number; issued: number; pending: number; colours: number; last_date: Date; top_name: string | null; top_code: string | null;
      }[]
    >`
      WITH ${scopedLines(f)}, ${displayNames("sn", "salesperson")},
      agg AS (
        SELECT lower(salesperson) AS k,
               COUNT(DISTINCT request_id)::int AS requests,
               COUNT(DISTINCT request_id) FILTER (WHERE status IS NULL OR status IN ('PENDING', 'OTHER'))::int AS open_requests,
               COUNT(DISTINCT request_id) FILTER (WHERE status = 'COMPLETED')::int AS completed_requests,
               COUNT(DISTINCT request_id) FILTER (WHERE status = 'DISPATCHED')::int AS dispatched_requests,
               COUNT(DISTINCT lower(customer_name))::int AS customers,
               COUNT(*)::int AS lines, SUM(quantity)::int AS requested, SUM(issued_qty)::int AS issued, SUM(pending)::int AS pending,
               COUNT(DISTINCT colour_id)::int AS colours, MAX(request_date) AS last_date
        FROM l GROUP BY 1
      ),
      top AS (
        SELECT DISTINCT ON (k) k, colour_id
        FROM (SELECT lower(salesperson) AS k, colour_id, SUM(quantity) AS q FROM l GROUP BY 1, 2) x
        ORDER BY k, q DESC, colour_id
      )
      SELECT agg.*, sn.name, tc.name AS top_name, tc.code AS top_code
      FROM agg JOIN sn ON sn.k = agg.k
      LEFT JOIN top ON top.k = agg.k LEFT JOIN colours tc ON tc.id = top.colour_id
      ORDER BY agg.requested DESC, sn.name
      LIMIT ${MAX_ROWS + 1}`,
  ]);
  const out = ranked(
    rows.slice(0, MAX_ROWS).map((r) => ({
      salesperson: r.name,
      historyHref: `/history?salesperson=${encodeURIComponent(r.name)}`,
      requests: r.requests,
      openRequests: r.open_requests,
      completedRequests: r.completed_requests,
      dispatchedRequests: r.dispatched_requests,
      customers: r.customers,
      lines: r.lines,
      ...demand(r, totals.requested),
      colours: r.colours,
      topColour: colourName(r.top_name, r.top_code),
      lastDate: iso(r.last_date),
    })),
    "salesperson",
  );
  const top = out[0];
  return {
    rows: out,
    truncated: rows.length > MAX_ROWS,
    summary: [
      ...totalsSummary(totals),
      { label: "Requested By names", value: qty(out.length) },
      ...(top && n(top.requested) > 0 ? [{ label: "Most samples requested", value: String(top.salesperson), hint: `${qty(n(top.requested))} pcs · ${formatPct(Number(top.share))} of demand` }] : []),
    ],
  };
}

const LOADERS: Record<ReportKey, (f: MisFilters, opts: Record<string, string>) => Promise<ReportData>> = {
  colours: colourReport,
  series: (f) => seriesReport(f),
  customers: (f) => customerReport(f),
  salespersons: (f) => salespersonReport(f),
};

export function loadReport(key: ReportKey, f: MisFilters, opts: Record<string, string> = {}): Promise<ReportData> {
  return LOADERS[key](f, opts);
}

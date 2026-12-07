// Sampling MIS dashboard: the five KPIs and the data of the four charts, all
// aggregated in PostgreSQL from live request, dispatch and stock tables.

import { REQUEST_STATUSES, type RequestStatusName } from "@/lib/domain/constants";
import { dbDateToIso, todayIso } from "@/lib/domain/dates";
import { MAX_BUCKETS, autoGranularity, bucketsBetween, fulfilmentRate, type Granularity, type MisFilters } from "@/lib/domain/mis";
import { prisma } from "../db";
import { CLOSED_UNISSUED_QTY, LINES_FROM, PENDING_QTY, colourScope, displayNames, lineScope } from "./scope";

const num = (v: unknown) => Number(v ?? 0);

/** Request-side totals for the lines in scope. Shared by the KPIs and every report summary. */
export async function scopeTotals(f: MisFilters) {
  const [r] = await prisma.$queryRaw<
    { requests: bigint; lines: bigint; requested: bigint | null; issued: bigint | null; pending: bigint | null; closed_unissued: bigint | null; first_date: Date | null; last_date: Date | null }[]
  >`
    SELECT COUNT(DISTINCT r.id) AS requests,
           COUNT(*) AS lines,
           SUM(i.quantity) AS requested,
           SUM(i.issued_qty) AS issued,
           SUM(${PENDING_QTY}) AS pending,
           SUM(${CLOSED_UNISSUED_QTY}) AS closed_unissued,
           MIN(r.request_date) AS first_date,
           MAX(r.request_date) AS last_date
    ${LINES_FROM}
    WHERE ${lineScope(f)}`;
  const requested = num(r.requested);
  const issued = num(r.issued);
  return {
    requests: num(r.requests),
    lines: num(r.lines),
    requested,
    issued,
    pending: num(r.pending),
    closedUnissued: num(r.closed_unissued),
    fulfilment: fulfilmentRate(requested, issued),
    firstDate: r.first_date ? dbDateToIso(r.first_date) : null,
    lastDate: r.last_date ? dbDateToIso(r.last_date) : null,
  };
}
export type ScopeTotals = Awaited<ReturnType<typeof scopeTotals>>;

/** Current stock on hand (point in time): only the series / colour filters apply. */
export async function stockTotals(f: MisFilters) {
  const [s] = await prisma.$queryRaw<{ pieces: bigint | null; specs: bigint; open_demand: bigint | null }[]>`
    SELECT SUM(s.quantity) AS pieces,
           COUNT(*) FILTER (WHERE s.quantity > 0) AS specs,
           (SELECT SUM(i.quantity - i.issued_qty)
              FROM request_items i JOIN sample_requests r ON r.id = i.request_id JOIN colours c ON c.id = i.colour_id
             WHERE (r.status IS NULL OR r.status IN ('PENDING', 'OTHER')) AND i.quantity > i.issued_qty AND ${colourScope(f)}) AS open_demand
    FROM stock_items s JOIN colours c ON c.id = s.colour_id
    WHERE ${colourScope(f)}`;
  return { pieces: num(s.pieces), specs: num(s.specs), openDemand: num(s.open_demand) };
}

export type TrendPoint = { bucket: string; requests: number; requested: number; issued: number };

/**
 * Requests and pieces per day / week / month. Empty buckets are filled with
 * zero so gaps show. Granularity is the user's choice when it fits, else the
 * coarsest that keeps the chart readable.
 */
async function trend(f: MisFilters, totals: ScopeTotals, wanted: Granularity | null, today: string): Promise<{ granularity: Granularity; points: TrendPoint[]; adjusted: boolean }> {
  const from = f.from ?? totals.firstDate;
  // A period running past today stops at today (no empty future days), unless requests are dated later.
  const upToNow = totals.lastDate && totals.lastDate > today ? totals.lastDate : today;
  const to = f.to ? (f.to > upToNow ? upToNow : f.to) : upToNow;
  if (!from || from > to) return { granularity: wanted ?? "day", points: [], adjusted: false };

  let g: Granularity = wanted ?? autoGranularity(from, to);
  let adjusted = false;
  // Too many bars to read: step up to weeks, then months.
  while (g !== "month" && bucketsBetween(from, to, g).length >= MAX_BUCKETS) {
    g = g === "day" ? "week" : "month";
    adjusted = true;
  }
  const rows = await prisma.$queryRaw<{ bucket: Date; requests: bigint; requested: bigint; issued: bigint }[]>`
    SELECT date_trunc(${g}, r.request_date::timestamp)::date AS bucket,
           COUNT(DISTINCT r.id) AS requests,
           SUM(i.quantity) AS requested,
           SUM(i.issued_qty) AS issued
    ${LINES_FROM}
    WHERE ${lineScope(f)}
    GROUP BY 1 ORDER BY 1`;
  const byBucket = new Map(rows.map((r) => [dbDateToIso(r.bucket), r]));
  const points = bucketsBetween(from, to, g).map((b) => {
    const r = byBucket.get(b);
    return { bucket: b, requests: num(r?.requests), requested: num(r?.requested), issued: num(r?.issued) };
  });
  return { granularity: g, points, adjusted };
}

export type ColourDemand = { id: string; name: string; code: string | null; series: string; requests: number; requested: number; issued: number };

async function topColours(f: MisFilters, limit = 10): Promise<ColourDemand[]> {
  const rows = await prisma.$queryRaw<{ id: string; name: string; code: string | null; series: string; requests: bigint; requested: bigint; issued: bigint }[]>`
    SELECT c.id, c.name, c.code, se.name AS series,
           COUNT(DISTINCT r.id) AS requests, SUM(i.quantity) AS requested, SUM(i.issued_qty) AS issued
    ${LINES_FROM} JOIN series se ON se.id = c.series_id
    WHERE ${lineScope(f)}
    GROUP BY c.id, c.name, c.code, se.name
    ORDER BY requested DESC, requests DESC, c.name
    LIMIT ${limit}`;
  return rows.map((r) => ({ ...r, requests: num(r.requests), requested: num(r.requested), issued: num(r.issued) }));
}

export type SalespersonPerformance = { name: string; requests: number; requested: number; issued: number };

/** Every salesperson in scope (names grouped case-insensitively). The chart picks its top ten per metric. */
async function salespersons(f: MisFilters): Promise<SalespersonPerformance[]> {
  const rows = await prisma.$queryRaw<{ name: string; requests: bigint; requested: bigint; issued: bigint }[]>`
    WITH ${displayNames("sn", "salesperson")}
    SELECT sn.name, COUNT(DISTINCT r.id) AS requests, SUM(i.quantity) AS requested, SUM(i.issued_qty) AS issued
    ${LINES_FROM}
    JOIN sn ON sn.k = lower(r.salesperson)
    WHERE ${lineScope(f)}
    GROUP BY sn.name
    ORDER BY requested DESC, sn.name
    LIMIT 500`;
  return rows.map((r) => ({ name: r.name, requests: num(r.requests), requested: num(r.requested), issued: num(r.issued) }));
}

/** Requests (not pieces) by live status. */
async function statuses(f: MisFilters): Promise<{ status: RequestStatusName | null; requests: number }[]> {
  const rows = await prisma.$queryRaw<{ status: RequestStatusName | null; requests: bigint }[]>`
    SELECT r.status::text AS status, COUNT(DISTINCT r.id) AS requests
    ${LINES_FROM}
    WHERE ${lineScope(f)}
    GROUP BY r.status`;
  const m = new Map(rows.map((r) => [r.status, num(r.requests)]));
  // null = Live Status not set yet.
  return [null, ...REQUEST_STATUSES].map((s) => ({ status: s, requests: m.get(s) ?? 0 }));
}

/** `today` (India time) is where a period running into the future stops; tests pin it. */
export async function getMisDashboard(f: MisFilters, granularity: Granularity | null, today: string = todayIso()) {
  const [totals, stock] = await Promise.all([scopeTotals(f), stockTotals(f)]);
  const [trendData, colours, people, status] = await Promise.all([trend(f, totals, granularity, today), topColours(f), salespersons(f), statuses(f)]);
  return { totals, stock, trend: trendData, topColours: colours, salespersons: people, statuses: status };
}
export type MisDashboard = Awaited<ReturnType<typeof getMisDashboard>>;

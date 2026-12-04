// The one place the MIS filters become SQL. Every KPI, chart and report reads
// request lines through `lineScope`, so they all count the same lines.
//
// Request lines in scope: request date in the period, the request's
// salesperson / customer (case-insensitive exact name), the line's colour and
// that colour's series. A request with several colours counts once in request
// counts (COUNT DISTINCT), and its lines' quantities are summed line by line,
// so nothing is double-counted.

import { Prisma } from "@prisma/client";
import type { MisFilters } from "@/lib/domain/mis";
import { listColours, listSeries } from "../colours";
import { prisma } from "../db";
import { historyNameSuggestions } from "../history";

/** Joins every line-level MIS query starts from: request_items i, sample_requests r, colours c. */
export const LINES_FROM = Prisma.sql`FROM request_items i JOIN sample_requests r ON r.id = i.request_id JOIN colours c ON c.id = i.colour_id`;

/** Pieces still to issue: only on open requests (Pending / Other), as in Request Management. */
export const PENDING_QTY = Prisma.sql`CASE WHEN r.status IN ('PENDING', 'OTHER') THEN i.quantity - i.issued_qty ELSE 0 END`;

/** Pieces never issued on requests already closed (Completed / Dispatched). */
export const CLOSED_UNISSUED_QTY = Prisma.sql`CASE WHEN r.status IN ('COMPLETED', 'DISPATCHED') THEN i.quantity - i.issued_qty ELSE 0 END`;

/** Conditions on the request (alias r): period and people. */
export function requestScope(f: MisFilters, { dates = true }: { dates?: boolean } = {}): Prisma.Sql {
  const c: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (dates && f.from) c.push(Prisma.sql`r.request_date >= ${f.from}::date`);
  if (dates && f.to) c.push(Prisma.sql`r.request_date <= ${f.to}::date`);
  if (f.salesperson) c.push(Prisma.sql`lower(r.salesperson) = lower(${f.salesperson})`);
  if (f.customer) c.push(Prisma.sql`lower(r.customer_name) = lower(${f.customer})`);
  return Prisma.join(c, " AND ");
}

/** Conditions on a colour (alias c, or the given alias): series and colour. */
export function colourScope(f: MisFilters, alias = "c"): Prisma.Sql {
  const a = Prisma.raw(alias);
  const c: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (f.seriesId) c.push(Prisma.sql`${a}.series_id = ${f.seriesId}`);
  if (f.colourId) c.push(Prisma.sql`${a}.id = ${f.colourId}`);
  return Prisma.join(c, " AND ");
}

/** Every filter, for queries over LINES_FROM. */
export function lineScope(f: MisFilters): Prisma.Sql {
  return Prisma.sql`${requestScope(f)} AND ${colourScope(f)}`;
}

/** True when a filter narrows the people (customer / salesperson). */
export const hasPartyFilter = (f: MisFilters) => !!(f.salesperson || f.customer);

/**
 * CTE `<name> (k, name)`: one spelling for each customer or salesperson name,
 * grouped case-insensitively. It is the most used spelling, as the filter lists
 * show it (ties: the latest, then alphabetical), whatever the database collation.
 */
export function displayNames(cte: "cn" | "sn", column: "customer_name" | "salesperson"): Prisma.Sql {
  const c = Prisma.raw(column);
  return Prisma.sql`
  ${Prisma.raw(cte)} AS (
    SELECT DISTINCT ON (lower(${c})) lower(${c}) AS k, ${c} AS name
    FROM sample_requests
    GROUP BY ${c}
    ORDER BY lower(${c}), COUNT(*) DESC, MAX(request_date) DESC, ${c}
  )`;
}

const colourLabel = (c: { name: string; seriesName: string; code: string | null }) => `${c.name} | ${c.seriesName}${c.code ? ` | ${c.code}` : ""}`;

/** Options for the filter bar: every name and colour ever recorded. */
export async function misLookups() {
  const [names, series, colours] = await Promise.all([historyNameSuggestions(), listSeries(), listColours()]);
  // One suggestion per name, whatever its capitalisation (filters match case-insensitively).
  const unique = (list: { name: string }[]) => {
    const seen = new Set<string>();
    return list.map((x) => x.name).filter((n) => !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase())).sort((a, b) => a.localeCompare(b));
  };
  return {
    customers: unique(names.customers),
    salespersons: unique(names.salespersons),
    series: series.map((s) => ({ id: s.id, name: s.name })),
    colours: colours.map((c) => ({ id: c.id, label: colourLabel(c) })),
  };
}
export type MisLookups = Awaited<ReturnType<typeof misLookups>>;

/** Names of the selected series / colour, for filter descriptions. */
export async function filterNames(f: MisFilters) {
  const [series, colour] = await Promise.all([
    f.seriesId ? prisma.series.findUnique({ where: { id: f.seriesId }, select: { name: true } }) : null,
    f.colourId ? prisma.colour.findUnique({ where: { id: f.colourId }, include: { series: { select: { name: true } } } }) : null,
  ]);
  return { series: series?.name ?? null, colour: colour ? colourLabel({ name: colour.name, seriesName: colour.series.name, code: colour.code }) : null };
}

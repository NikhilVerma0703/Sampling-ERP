// Request History / Search: every request ever recorded, found by customer or
// salesperson (partial, case-insensitive), with date / status / transport
// filters. Searches the whole database and pages on the server, so old
// requests are as reachable as new ones.

import type { Prisma, RequestStatus, TransportMode } from "@prisma/client";
import { dbDateToIso, isoToDbDate, parseDateInput } from "@/lib/domain/dates";
import { cleanText } from "@/lib/domain/normalize";
import { prisma } from "./db";
import { recordedAsOf } from "./requests";

const STATUSES: RequestStatus[] = ["PENDING", "COMPLETED", "DISPATCHED", "OTHER"];
const TRANSPORTS: TransportMode[] = ["COURIER", "BY_HAND", "CONTAINER", "OTHER"];

export type HistoryParams = {
  customer?: string;
  salesperson?: string;
  from?: string;
  to?: string;
  status?: string;
  transport?: string;
  page?: number;
  pageSize?: number;
};

/** Reads and validates the filters (URL values are untrusted). */
export function historyParams(get: (k: string) => string | undefined): HistoryParams {
  const text = (k: string) => cleanText(get(k) ?? "").slice(0, 120) || undefined;
  const date = (k: string) => parseDateInput(get(k) ?? "") ?? undefined;
  const status = get("status");
  const transport = get("transport");
  const page = Number(get("page"));
  const pageSize = Number(get("pageSize"));
  return {
    customer: text("customer"),
    salesperson: text("salesperson"),
    from: date("from"),
    to: date("to"),
    status: status && (status === "NONE" || STATUSES.includes(status as RequestStatus)) ? status : undefined,
    transport: transport && TRANSPORTS.includes(transport as TransportMode) ? transport : undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: [10, 25, 50, 100].includes(pageSize) ? pageSize : 25,
  };
}

export function historyWhere(p: HistoryParams): Prisma.SampleRequestWhereInput {
  const and: Prisma.SampleRequestWhereInput[] = [];
  if (p.customer) and.push({ customerName: { contains: p.customer, mode: "insensitive" } });
  if (p.salesperson) and.push({ salesperson: { contains: p.salesperson, mode: "insensitive" } });
  if (p.from) and.push({ requestDate: { gte: isoToDbDate(p.from) } });
  if (p.to) and.push({ requestDate: { lte: isoToDbDate(p.to) } });
  if (p.status) and.push({ status: p.status === "NONE" ? null : (p.status as RequestStatus) });
  if (p.transport) and.push({ transportMode: p.transport as TransportMode });
  return and.length ? { AND: and } : {};
}

const include = {
  items: {
    orderBy: { lineNo: "asc" },
    include: { colour: { include: { series: true } }, size: true, thickness: true, finish: true },
  },
  upload: { select: { id: true, fileName: true } },
  dispatches: { select: { dispatchNo: true, dispatchDate: true }, orderBy: { dispatchDate: "desc" } },
} satisfies Prisma.SampleRequestInclude;

type Row = Prisma.SampleRequestGetPayload<{ include: typeof include }>;

function toHistoryRequest(r: Row) {
  return {
    id: r.id,
    requestNo: r.requestNo,
    requestDate: dbDateToIso(r.requestDate),
    customerName: r.customerName,
    salesperson: r.salesperson,
    source: r.source,
    upload: r.upload,
    status: r.status,
    statusOther: r.statusOther,
    transportMode: r.transportMode,
    trackingNumber: r.trackingNumber,
    handPersonName: r.handPersonName,
    transportOther: r.transportOther,
    remarks: r.remarks,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    dispatches: r.dispatches.map((d) => ({ dispatchNo: d.dispatchNo, dispatchDate: dbDateToIso(d.dispatchDate) })),
    items: r.items.map((i) => ({
      id: i.id,
      lineNo: i.lineNo,
      colourName: i.colour.name,
      seriesName: i.colour.series.name,
      colourCode: i.colour.code,
      recordedAs: recordedAsOf(i),
      size: i.size.value,
      thickness: i.thickness.value,
      finish: i.finish.value,
      quantity: i.quantity,
      issuedQty: i.issuedQty,
      remaining: i.quantity - i.issuedQty,
      stockAtEntry: i.stockAtEntry,
      remarks: i.remarks,
    })),
  };
}

export type HistoryRequest = ReturnType<typeof toHistoryRequest>;

export async function searchHistory(p: HistoryParams) {
  const pageSize = Math.min(Math.max(p.pageSize ?? 25, 5), 100);
  const page = Math.max(p.page ?? 1, 1);
  const where = historyWhere(p);
  const [rows, total, lines] = await Promise.all([
    prisma.sampleRequest.findMany({
      where,
      include,
      orderBy: [{ requestDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.sampleRequest.count({ where }),
    prisma.requestItem.aggregate({ where: { request: where }, _count: { _all: true }, _sum: { quantity: true, issuedQty: true } }),
  ]);
  const requested = lines._sum.quantity ?? 0;
  const issued = lines._sum.issuedQty ?? 0;
  return {
    requests: rows.map(toHistoryRequest),
    total,
    page,
    pageSize,
    totals: { requests: total, lines: lines._count._all, requested, issued, remaining: requested - issued },
  };
}

/** Every matching request (for the Excel export), in pages to keep memory flat. */
export async function allHistory(p: HistoryParams, max = 20000) {
  const where = historyWhere(p);
  const out: HistoryRequest[] = [];
  for (let skip = 0; skip < max; skip += 500) {
    const rows = await prisma.sampleRequest.findMany({ where, include, orderBy: [{ requestDate: "desc" }, { createdAt: "desc" }], skip, take: 500 });
    out.push(...rows.map(toHistoryRequest));
    if (rows.length < 500) break;
  }
  return out;
}

/** Customer and salesperson names for the search suggestions, most used first. */
export async function historyNameSuggestions() {
  const [customers, salespersons] = await Promise.all([
    prisma.sampleRequest.groupBy({ by: ["customerName"], _count: { _all: true }, orderBy: { _count: { customerName: "desc" } }, take: 2000 }),
    prisma.sampleRequest.groupBy({ by: ["salesperson"], _count: { _all: true }, orderBy: { _count: { salesperson: "desc" } }, take: 1000 }),
  ]);
  return {
    customers: customers.map((c) => ({ name: c.customerName, requests: c._count._all })),
    salespersons: salespersons.map((s) => ({ name: s.salesperson, requests: s._count._all })),
  };
}

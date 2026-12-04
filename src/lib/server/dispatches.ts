// Dispatch Tracking: every dispatch ever recorded, newest first — when it went,
// how it was sent (courier + tracking no., by hand + person, container, other)
// and what was in it. Read-only: a dispatch is recorded on its request's page,
// which is where stock is deducted.

import type { Prisma, TransportMode } from "@prisma/client";
import { isoToDbDate, parseDateInput } from "@/lib/domain/dates";
import { cleanText } from "@/lib/domain/normalize";
import { prisma } from "./db";

const TRANSPORTS: TransportMode[] = ["COURIER", "BY_HAND", "CONTAINER", "OTHER"];
/** Filter value for dispatches saved without a mode of transport. */
export const TRANSPORT_NOT_RECORDED = "NONE";

export type DispatchParams = {
  /** Dispatch / request no., customer, salesperson, tracking no., person, remarks. */
  q?: string;
  transport?: TransportMode | typeof TRANSPORT_NOT_RECORDED;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
};

export function dispatchParams(get: (k: string) => string | undefined): DispatchParams {
  const transport = get("transport");
  const page = Number(get("page"));
  const pageSize = Number(get("pageSize"));
  return {
    q: cleanText(get("q") ?? "").slice(0, 120) || undefined,
    transport:
      transport === TRANSPORT_NOT_RECORDED || TRANSPORTS.includes(transport as TransportMode)
        ? (transport as DispatchParams["transport"])
        : undefined,
    from: parseDateInput(get("from") ?? "") ?? undefined,
    to: parseDateInput(get("to") ?? "") ?? undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: [10, 25, 50, 100].includes(pageSize) ? pageSize : 25,
  };
}

function dispatchWhere(p: DispatchParams): Prisma.DispatchWhereInput {
  const and: Prisma.DispatchWhereInput[] = [];
  if (p.transport) and.push({ transportMode: p.transport === TRANSPORT_NOT_RECORDED ? null : p.transport });
  if (p.from) and.push({ dispatchDate: { gte: isoToDbDate(p.from) } });
  if (p.to) and.push({ dispatchDate: { lte: isoToDbDate(p.to) } });
  if (p.q) {
    const contains = { contains: p.q, mode: "insensitive" } as const;
    and.push({
      OR: [
        { dispatchNo: contains },
        { trackingNumber: contains },
        { handPersonName: contains },
        { transportOther: contains },
        { remarks: contains },
        { request: { requestNo: contains } },
        { request: { customerName: contains } },
        { request: { salesperson: contains } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

const include = {
  request: { select: { id: true, requestNo: true, customerName: true, salesperson: true, status: true, statusOther: true } },
  lines: {
    include: {
      requestItem: {
        select: {
          lineNo: true,
          colour: { select: { name: true, code: true, series: { select: { name: true } } } },
          size: { select: { value: true } },
          thickness: { select: { value: true } },
          finish: { select: { value: true } },
        },
      },
    },
  },
} satisfies Prisma.DispatchInclude;

type DispatchWithLines = Prisma.DispatchGetPayload<{ include: typeof include }>;

function toRow(d: DispatchWithLines) {
  const lines = d.lines
    .map((l) => ({
      lineNo: l.requestItem.lineNo,
      colourName: l.requestItem.colour.name,
      seriesName: l.requestItem.colour.series.name,
      colourCode: l.requestItem.colour.code,
      size: l.requestItem.size.value,
      thickness: l.requestItem.thickness.value,
      finish: l.requestItem.finish.value,
      quantity: l.quantity,
    }))
    .sort((a, b) => a.lineNo - b.lineNo);
  return {
    id: d.id,
    dispatchNo: d.dispatchNo,
    dispatchDate: d.dispatchDate,
    transportMode: d.transportMode,
    trackingNumber: d.trackingNumber,
    handPersonName: d.handPersonName,
    transportOther: d.transportOther,
    remarks: d.remarks,
    createdAt: d.createdAt,
    request: d.request,
    lines,
    pieces: lines.reduce((n, l) => n + l.quantity, 0),
  };
}

export type DispatchRow = ReturnType<typeof toRow>;

const ORDER: Prisma.DispatchOrderByWithRelationInput[] = [{ dispatchDate: "desc" }, { createdAt: "desc" }];

/** One page of dispatches plus totals for everything that matches the filters. */
export async function listDispatches(p: DispatchParams) {
  const where = dispatchWhere(p);
  const [rows, total, pieces] = await Promise.all([
    prisma.dispatch.findMany({ where, include, orderBy: ORDER, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
    prisma.dispatch.count({ where }),
    prisma.dispatchLine.aggregate({ where: { dispatch: where }, _sum: { quantity: true } }),
  ]);
  return { rows: rows.map(toRow), total, pieces: pieces._sum.quantity ?? 0, page: p.page, pageSize: p.pageSize };
}

/** Every matching dispatch, for the Excel export. */
export async function allDispatches(p: DispatchParams) {
  const rows = await prisma.dispatch.findMany({ where: dispatchWhere(p), include, orderBy: ORDER });
  return rows.map(toRow);
}

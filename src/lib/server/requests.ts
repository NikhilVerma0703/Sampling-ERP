// Sample requests: parent request (customer, salesperson, status, transport)
// and child lines (one colour + specification each).
//
// Availability is never stored — it is computed from the live stock balance
// every time a request is shown, so it is always current after any stock
// change or request edit.

import { createHash } from "node:crypto";
import type { Prisma, RequestSource, RequestStatus, TransportMode } from "@prisma/client";
import { lineAvailability, summariseAvailability, type LineAvailability } from "@/lib/domain/availability";
import { colourLabel } from "@/lib/domain/colours";
import { isoToDbDate, dbDateToIso } from "@/lib/domain/dates";
import { cleanText } from "@/lib/domain/normalize";
import { requestFingerprint } from "@/lib/domain/request-rows";
import type { SpecNormalised } from "@/lib/domain/normalize";
import { audit, diff } from "./audit";
import { nextNumber } from "./counters";
import { prisma, type Tx } from "./db";
import { openDemandMap, moveStock } from "./inventory";
import { BusinessError } from "./result";
import { resolveSpec, resolveSpecText } from "./specs";
import { colourStockLines } from "./stock-options";

export type NewRequestLine = {
  colourId: string;
  size: SpecNormalised;
  thickness: SpecNormalised;
  finish: SpecNormalised;
  quantity: number;
  remarks?: string | null;
  sourceRow?: number | null;
};

export type NewRequest = {
  requestDate: string;
  customerName: string;
  salesperson: string;
  source: RequestSource;
  uploadId?: string | null;
  remarks?: string | null;
  lines: NewRequestLine[];
};

export function hashFingerprint(fp: string): string {
  return createHash("sha256").update(fp).digest("hex");
}

export function fingerprintOf(r: Pick<NewRequest, "requestDate" | "customerName" | "salesperson" | "lines">): string {
  return hashFingerprint(
    requestFingerprint(
      r.requestDate,
      r.customerName,
      r.salesperson,
      r.lines.map((l) => ({ colourId: l.colourId, sizeKey: l.size.key, thicknessKey: l.thickness.key, finishKey: l.finish.key, quantity: l.quantity })),
    ),
  );
}

type Combo = { colourId: string; sizeId: string; thicknessId: string; finishId: string };

/**
 * What a line looked like when it was recorded: colour name / series / code
 * and the stock balance of the exact combination at that moment. Stored on
 * the line so history stays accurate after later master or stock changes.
 */
export async function entrySnapshots(tx: Tx, combos: Combo[]) {
  const colourIds = Array.from(new Set(combos.map((c) => c.colourId)));
  const [colours, stock] = await Promise.all([
    tx.colour.findMany({ where: { id: { in: colourIds } }, select: { id: true, name: true, code: true, series: { select: { name: true } } } }),
    tx.stockItem.findMany({ where: { colourId: { in: colourIds } }, select: { colourId: true, sizeId: true, thicknessId: true, finishId: true, quantity: true } }),
  ]);
  const colourById = new Map(colours.map((c) => [c.id, c]));
  const stockByCombo = new Map(stock.map((x) => [comboOf(x), x.quantity]));
  return (c: Combo) => {
    const col = colourById.get(c.colourId);
    return {
      colourNameAtEntry: col?.name ?? null,
      seriesNameAtEntry: col?.series.name ?? null,
      colourCodeAtEntry: col?.code ?? null,
      stockAtEntry: stockByCombo.get(comboOf(c)) ?? 0,
    };
  };
}

/** Creates one parent request with its lines inside the caller's transaction. */
export async function insertRequest(tx: Tx, r: NewRequest) {
  if (r.lines.length === 0) throw new BusinessError("A request needs at least one colour line");
  const date = isoToDbDate(r.requestDate);
  const requestNo = await nextNumber(tx, "SR", date.getUTCFullYear());
  const seen = new Set<string>();
  const items: Prisma.RequestItemCreateManyRequestInput[] = [];
  let lineNo = 0;
  for (const l of r.lines) {
    const sizeId = await resolveSpec(tx, "SIZE", l.size);
    const thicknessId = await resolveSpec(tx, "THICKNESS", l.thickness);
    const finishId = await resolveSpec(tx, "FINISH", l.finish);
    const k = `${l.colourId}|${sizeId}|${thicknessId}|${finishId}`;
    if (seen.has(k)) {
      throw new BusinessError("The same colour with the same size, thickness and finish appears twice. Combine the quantities into one line.");
    }
    seen.add(k);
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new BusinessError("Every quantity must be a whole number above zero");
    items.push({
      lineNo: ++lineNo,
      colourId: l.colourId,
      sizeId,
      thicknessId,
      finishId,
      quantity: l.quantity,
      remarks: l.remarks || null,
      sourceRow: l.sourceRow ?? null,
    });
  }
  const snap = await entrySnapshots(tx, items);
  for (const it of items) Object.assign(it, snap(it));
  const created = await tx.sampleRequest.create({
    data: {
      requestNo,
      requestDate: date,
      customerName: cleanText(r.customerName),
      salesperson: cleanText(r.salesperson),
      source: r.source,
      uploadId: r.uploadId ?? null,
      fingerprint: fingerprintOf(r),
      remarks: r.remarks || null,
      items: { createMany: { data: items } },
    },
  });
  await audit(tx, "SampleRequest", created.id, "create", { requestNo, source: r.source, lines: items.length });
  return created;
}

export async function createRequest(r: NewRequest) {
  const colourIds = Array.from(new Set(r.lines.map((l) => l.colourId)));
  return prisma.$transaction(async (tx) => {
    const found = await tx.colour.count({ where: { id: { in: colourIds } } });
    if (found !== colourIds.length) throw new BusinessError("One of the selected colours no longer exists. Refresh and pick again.");
    return insertRequest(tx, r);
  });
}

/** Requests with the same content already in the ERP (same date, customer, salesperson and lines). */
export async function findByFingerprint(fingerprints: string[], db: Tx = prisma) {
  if (fingerprints.length === 0) return [];
  return db.sampleRequest.findMany({
    where: { fingerprint: { in: fingerprints } },
    select: { id: true, requestNo: true, fingerprint: true, createdAt: true },
  });
}

// ───────────────────────────── Availability ─────────────────────────────

type ItemForAvailability = { colourId: string; sizeId: string; thicknessId: string; finishId: string; quantity: number; issuedQty: number };

/** Current stock balance for each line's exact combination (0 when the combination was never stocked). */
export async function stockFor(items: ItemForAvailability[], db: Tx = prisma) {
  const colourIds = Array.from(new Set(items.map((i) => i.colourId)));
  if (colourIds.length === 0) return new Map<string, { id: string; quantity: number }>();
  const stock = await db.stockItem.findMany({
    where: { colourId: { in: colourIds } },
    select: { id: true, colourId: true, sizeId: true, thicknessId: true, finishId: true, quantity: true },
  });
  return new Map(stock.map((s) => [`${s.colourId}|${s.sizeId}|${s.thicknessId}|${s.finishId}`, { id: s.id, quantity: s.quantity }]));
}

export const comboOf = (i: { colourId: string; sizeId: string; thicknessId: string; finishId: string }) =>
  `${i.colourId}|${i.sizeId}|${i.thicknessId}|${i.finishId}`;

// ─────────────────────────────── Listing ───────────────────────────────

export type RequestListParams = {
  q?: string;
  status?: RequestStatus;
  source?: RequestSource;
  transport?: TransportMode;
  salesperson?: string;
  from?: string;
  to?: string;
  availability?: "AVAILABLE" | "PARTIAL" | "UNAVAILABLE" | "ISSUED" | "SHORT";
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

const itemInclude = {
  colour: { include: { series: true } },
  size: true,
  thickness: true,
  finish: true,
} as const;

export type RequestItemView = {
  id: string;
  lineNo: number;
  colourId: string;
  colourName: string;
  colourCode: string | null;
  seriesName: string;
  colourLabel: string;
  sizeId: string;
  thicknessId: string;
  finishId: string;
  size: string;
  thickness: string;
  finish: string;
  sizeKey: string;
  thicknessKey: string;
  finishKey: string;
  remarks: string | null;
  sourceRow: number | null;
  stockItemId: string | null;
  availability: LineAvailability;
  /** Colour label when the line was recorded, if it differs from today's colour master. */
  recordedAs: string | null;
  /** Stock of the exact combination when the line was recorded (null = not recorded). */
  stockAtEntry: number | null;
};

/** The colour label as recorded, when today's colour master shows it differently (renamed / recoded). */
export function recordedAsOf(i: {
  colourNameAtEntry: string | null;
  seriesNameAtEntry: string | null;
  colourCodeAtEntry: string | null;
  colour: { name: string; code: string | null; series: { name: string } };
}): string | null {
  if (!i.colourNameAtEntry) return null;
  const then = colourLabel({ name: i.colourNameAtEntry, code: i.colourCodeAtEntry, seriesName: i.seriesNameAtEntry ?? i.colour.series.name });
  const now = colourLabel({ name: i.colour.name, code: i.colour.code, seriesName: i.colour.series.name });
  return then === now ? null : then;
}

function toItemView(
  i: Prisma.RequestItemGetPayload<{ include: typeof itemInclude }>,
  stock: Map<string, { id: string; quantity: number }>,
): RequestItemView {
  const s = stock.get(comboOf(i));
  return {
    id: i.id,
    lineNo: i.lineNo,
    colourId: i.colourId,
    colourName: i.colour.name,
    colourCode: i.colour.code,
    seriesName: i.colour.series.name,
    colourLabel: colourLabel({ name: i.colour.name, code: i.colour.code, seriesName: i.colour.series.name }),
    sizeId: i.sizeId,
    thicknessId: i.thicknessId,
    finishId: i.finishId,
    size: i.size.value,
    thickness: i.thickness.value,
    finish: i.finish.value,
    sizeKey: i.size.valueKey,
    thicknessKey: i.thickness.valueKey,
    finishKey: i.finish.valueKey,
    remarks: i.remarks,
    sourceRow: i.sourceRow,
    stockItemId: s?.id ?? null,
    availability: lineAvailability(i.quantity, i.issuedQty, s?.quantity ?? 0),
    recordedAs: recordedAsOf(i),
    stockAtEntry: i.stockAtEntry,
  };
}

export async function listRequests(params: RequestListParams) {
  const pageSize = Math.min(Math.max(params.pageSize ?? 25, 10), 100);
  const page = Math.max(params.page ?? 1, 1);
  const and: Prisma.SampleRequestWhereInput[] = [];
  if (params.q) {
    const q = params.q.trim();
    and.push({
      OR: [
        { requestNo: { contains: q, mode: "insensitive" } },
        { customerName: { contains: q, mode: "insensitive" } },
        { salesperson: { contains: q, mode: "insensitive" } },
        { remarks: { contains: q, mode: "insensitive" } },
        { trackingNumber: { contains: q, mode: "insensitive" } },
        { items: { some: { colour: { name: { contains: q, mode: "insensitive" } } } } },
        { items: { some: { colour: { code: { equals: q } } } } },
      ],
    });
  }
  if (params.status) and.push({ status: params.status });
  if (params.source) and.push({ source: params.source });
  if (params.transport) and.push({ transportMode: params.transport });
  if (params.salesperson) and.push({ salesperson: { equals: params.salesperson, mode: "insensitive" } });
  if (params.from) and.push({ requestDate: { gte: isoToDbDate(params.from) } });
  if (params.to) and.push({ requestDate: { lte: isoToDbDate(params.to) } });
  const where: Prisma.SampleRequestWhereInput = and.length ? { AND: and } : {};

  const dir = params.dir === "asc" ? "asc" : "desc";
  const orderBy: Prisma.SampleRequestOrderByWithRelationInput[] =
    params.sort === "requestDate"
      ? [{ requestDate: dir }, { createdAt: dir }]
      : params.sort === "customerName"
        ? [{ customerName: dir }]
        : params.sort === "salesperson"
          ? [{ salesperson: dir }]
          : params.sort === "requestNo"
            ? [{ requestNo: dir }]
            : params.sort === "status"
              ? [{ status: dir }, { createdAt: "desc" }]
              : [{ createdAt: dir }, { requestNo: dir }]; // latest uploads first by default

  // Availability filters depend on live stock, so those load all matches and filter in memory.
  const computed = !!params.availability;
  const [requests, total] = await Promise.all([
    prisma.sampleRequest.findMany({
      where,
      orderBy,
      include: { items: { include: itemInclude, orderBy: { lineNo: "asc" } }, upload: { select: { id: true, fileName: true } } },
      ...((computed ? { take: 2000 } : { skip: (page - 1) * pageSize, take: pageSize }) as { skip?: number; take: number }),
    }),
    computed ? Promise.resolve(0) : prisma.sampleRequest.count({ where }),
  ]);

  const stock = await stockFor(requests.flatMap((r) => r.items));
  let rows = requests.map((r) => {
    const items = r.items.map((i) => toItemView(i, stock));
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
      items,
      summary: summariseAvailability(items.map((i) => i.availability)),
    };
  });
  let count = total;
  if (computed) {
    rows = rows.filter((r) =>
      params.availability === "SHORT" ? r.summary.shortage > 0 : r.summary.state === params.availability,
    );
    count = rows.length;
    rows = rows.slice((page - 1) * pageSize, page * pageSize);
  }
  return { rows, total: count, page, pageSize };
}

export type RequestListRow = Awaited<ReturnType<typeof listRequests>>["rows"][number];

export async function listSalespersons(): Promise<string[]> {
  const rows = await prisma.sampleRequest.findMany({ distinct: ["salesperson"], select: { salesperson: true }, orderBy: { salesperson: "asc" } });
  return rows.map((r) => r.salesperson);
}

export async function getRequestDetail(id: string) {
  const r = await prisma.sampleRequest.findUnique({
    where: { id },
    include: {
      items: { include: itemInclude, orderBy: { lineNo: "asc" } },
      upload: { select: { id: true, fileName: true, createdAt: true } },
      dispatches: {
        include: { lines: { include: { requestItem: { include: { colour: true, size: true, thickness: true, finish: true } } } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!r) return null;
  const [stock, demand, history, stockLines] = await Promise.all([
    stockFor(r.items),
    openDemandMap(prisma, r.id),
    prisma.auditLog.findMany({ where: { entity: "SampleRequest", entityId: id }, orderBy: { createdAt: "asc" } }),
    colourStockLines(r.items.map((i) => i.colourId), { excludeRequestId: r.id }),
  ]);
  const items = r.items.map((i) => {
    const v = toItemView(i, stock);
    const d = demand.get(comboOf(i));
    return { ...v, otherDemand: d?.qty ?? 0, otherRequests: d?.requests ?? 0 };
  });
  return {
    ...r,
    requestDate: dbDateToIso(r.requestDate),
    items,
    summary: summariseAvailability(items.map((i) => i.availability)),
    history,
    stockLines,
    stockCheckedAt: new Date().toISOString(),
  };
}

export type RequestDetail = NonNullable<Awaited<ReturnType<typeof getRequestDetail>>>;

// ─────────────────────────────── Editing ───────────────────────────────

export type RequestUpdate = {
  requestDate: string;
  customerName: string;
  salesperson: string;
  status: RequestStatus;
  statusOther: string | null;
  transportMode: TransportMode | null;
  trackingNumber: string | null;
  handPersonName: string | null;
  transportOther: string | null;
  remarks: string | null;
};

/** Normalises the transport sub-fields: only the field belonging to the chosen mode is kept. */
export function normaliseTransport(u: Pick<RequestUpdate, "transportMode" | "trackingNumber" | "handPersonName" | "transportOther">) {
  return {
    transportMode: u.transportMode,
    trackingNumber: u.transportMode === "COURIER" ? cleanText(u.trackingNumber) || null : null,
    handPersonName: u.transportMode === "BY_HAND" ? cleanText(u.handPersonName) || null : null,
    transportOther: u.transportMode === "OTHER" ? cleanText(u.transportOther) || null : null,
  };
}

export async function updateRequest(id: string, u: RequestUpdate) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.sampleRequest.findUnique({ where: { id } });
    if (!before) throw new BusinessError("Request not found");
    if (u.status === "OTHER" && !cleanText(u.statusOther)) throw new BusinessError("Describe the status", { statusOther: "Required when status is Other" });
    if (u.transportMode === "OTHER" && !cleanText(u.transportOther)) {
      throw new BusinessError("Describe the transport method", { transportOther: "Required when transport is Other" });
    }
    const data = {
      requestDate: isoToDbDate(u.requestDate),
      customerName: cleanText(u.customerName),
      salesperson: cleanText(u.salesperson),
      status: u.status,
      statusOther: u.status === "OTHER" ? cleanText(u.statusOther) : null,
      ...normaliseTransport(u),
      remarks: cleanText(u.remarks) || null,
    };
    const changes = diff(
      { ...before, requestDate: dbDateToIso(before.requestDate) } as Record<string, unknown>,
      { ...data, requestDate: u.requestDate },
    );
    if (Object.keys(changes).length === 0) return { changed: false };
    await tx.sampleRequest.update({ where: { id }, data });
    await audit(tx, "SampleRequest", id, "update", changes as Prisma.InputJsonValue);
    return { changed: true };
  });
}

/** Quick inline update from the management table (status / transport / remarks). */
export async function patchRequest(id: string, patch: Partial<RequestUpdate>) {
  const before = await prisma.sampleRequest.findUnique({ where: { id } });
  if (!before) throw new BusinessError("Request not found");
  return updateRequest(id, {
    requestDate: patch.requestDate ?? dbDateToIso(before.requestDate),
    customerName: patch.customerName ?? before.customerName,
    salesperson: patch.salesperson ?? before.salesperson,
    status: patch.status ?? before.status,
    statusOther: patch.statusOther !== undefined ? patch.statusOther : before.statusOther,
    transportMode: patch.transportMode !== undefined ? patch.transportMode : before.transportMode,
    trackingNumber: patch.trackingNumber !== undefined ? patch.trackingNumber : before.trackingNumber,
    handPersonName: patch.handPersonName !== undefined ? patch.handPersonName : before.handPersonName,
    transportOther: patch.transportOther !== undefined ? patch.transportOther : before.transportOther,
    remarks: patch.remarks !== undefined ? patch.remarks : before.remarks,
  });
}

export type ItemEdit = { colourId: string; size: string; thickness: string; finish: string; quantity: number; remarks: string | null };

/**
 * Edits one line. Once pieces have been issued against a line its colour and
 * specification are locked (they are tied to stock movements), and its
 * quantity cannot go below what was already issued.
 */
export async function updateRequestItem(itemId: string, e: ItemEdit) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.requestItem.findUnique({ where: { id: itemId }, include: itemInclude });
    if (!item) throw new BusinessError("Line not found");
    const size = await resolveSpecText(tx, "SIZE", e.size, "size");
    const thickness = await resolveSpecText(tx, "THICKNESS", e.thickness, "thickness");
    const finish = await resolveSpecText(tx, "FINISH", e.finish, "finish");
    const specChanged =
      e.colourId !== item.colourId || size.id !== item.sizeId || thickness.id !== item.thicknessId || finish.id !== item.finishId;
    if (specChanged && item.issuedQty > 0) {
      throw new BusinessError("Colour and specification can't be changed after pieces were issued against this line.");
    }
    if (!Number.isInteger(e.quantity) || e.quantity <= 0) throw new BusinessError("Quantity must be a whole number above zero", { quantity: "Invalid" });
    if (e.quantity < item.issuedQty) {
      throw new BusinessError(`Quantity can't be less than the ${item.issuedQty} already issued`, { quantity: `Min ${item.issuedQty}` });
    }
    if (specChanged) {
      const clash = await tx.requestItem.findFirst({
        where: { requestId: item.requestId, colourId: e.colourId, sizeId: size.id, thicknessId: thickness.id, finishId: finish.id, NOT: { id: itemId } },
      });
      if (clash) throw new BusinessError(`Line ${clash.lineNo} already has this colour and specification.`);
    }
    const combo = { colourId: e.colourId, sizeId: size.id, thicknessId: thickness.id, finishId: finish.id };
    // A new colour / spec is a new requirement: record what it looked like now.
    const snapshot = specChanged ? (await entrySnapshots(tx, [combo]))(combo) : {};
    await tx.requestItem.update({
      where: { id: itemId },
      data: { ...combo, quantity: e.quantity, remarks: cleanText(e.remarks) || null, ...snapshot },
    });
    await audit(tx, "SampleRequest", item.requestId, "edit-line", {
      line: item.lineNo,
      before: { colour: item.colour.name, size: item.size.value, thickness: item.thickness.value, finish: item.finish.value, quantity: item.quantity },
      after: { colourId: e.colourId, size: size.spec.value, thickness: thickness.spec.value, finish: finish.spec.value, quantity: e.quantity },
    });
    return item.requestId;
  });
}

export async function addRequestItems(requestId: string, lines: NewRequestLine[]) {
  return prisma.$transaction(async (tx) => {
    const req = await tx.sampleRequest.findUnique({ where: { id: requestId }, include: { items: true } });
    if (!req) throw new BusinessError("Request not found");
    let lineNo = req.items.reduce((m, i) => Math.max(m, i.lineNo), 0);
    const existing = new Set(req.items.map(comboOf));
    for (const l of lines) {
      const sizeId = await resolveSpec(tx, "SIZE", l.size);
      const thicknessId = await resolveSpec(tx, "THICKNESS", l.thickness);
      const finishId = await resolveSpec(tx, "FINISH", l.finish);
      const k = comboOf({ colourId: l.colourId, sizeId, thicknessId, finishId });
      if (existing.has(k)) throw new BusinessError("This request already has a line with the same colour and specification.");
      existing.add(k);
      const combo = { colourId: l.colourId, sizeId, thicknessId, finishId };
      await tx.requestItem.create({
        data: { requestId, lineNo: ++lineNo, ...combo, quantity: l.quantity, remarks: l.remarks || null, ...(await entrySnapshots(tx, [combo]))(combo) },
      });
    }
    await audit(tx, "SampleRequest", requestId, "add-lines", { count: lines.length });
  });
}

export async function deleteRequestItem(itemId: string) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.requestItem.findUnique({ where: { id: itemId }, include: { colour: true, request: { include: { _count: { select: { items: true } } } } } });
    if (!item) throw new BusinessError("Line not found");
    if (item.issuedQty > 0) throw new BusinessError("This line has issued pieces and can't be removed.");
    if (item.request._count.items <= 1) throw new BusinessError("A request must keep at least one line. Delete the request instead.");
    await tx.requestItem.delete({ where: { id: itemId } });
    await audit(tx, "SampleRequest", item.requestId, "remove-line", { line: item.lineNo, colour: item.colour.name, quantity: item.quantity });
    return item.requestId;
  });
}

export async function deleteRequest(id: string) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.sampleRequest.findUnique({ where: { id }, include: { _count: { select: { dispatches: true } } } });
    if (!r) throw new BusinessError("Request not found");
    if (r._count.dispatches > 0) throw new BusinessError("Samples were already issued for this request, so it can't be deleted. Change its status instead.");
    await tx.sampleRequest.delete({ where: { id } });
    await audit(tx, "SampleRequest", id, "delete", { requestNo: r.requestNo, customer: r.customerName });
  });
}

// ─────────────────────────────── Dispatch ───────────────────────────────

export type DispatchInput = {
  requestId: string;
  idempotencyKey: string;
  dispatchDate: string;
  transportMode: TransportMode | null;
  trackingNumber: string | null;
  handPersonName: string | null;
  transportOther: string | null;
  remarks: string | null;
  lines: { requestItemId: string; quantity: number }[];
  /** Move the request to "Dispatched" when every line is fully issued. */
  markDispatched: boolean;
};

/**
 * Confirms that samples were physically issued and deducts them from stock.
 *
 * Safety:
 * - The Dispatch row (with its unique idempotency key) is written FIRST, so a
 *   repeated submit waits on the unique index and then fails before any stock
 *   is touched; the earlier dispatch is returned instead.
 * - Each line's issued quantity rises only if it stays ≤ requested (conditional
 *   UPDATE + CHECK constraint).
 * - Each stock balance falls only if it stays ≥ 0 (conditional UPDATE + CHECK).
 * - Everything is one transaction: any failure leaves stock and request untouched.
 */
export async function createDispatch(input: DispatchInput) {
  const existing = await prisma.dispatch.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { id: existing.id, dispatchNo: existing.dispatchNo, duplicate: true, statusChanged: false };

  const lines = input.lines.filter((l) => l.quantity > 0);
  if (lines.length === 0) throw new BusinessError("Enter the quantity issued for at least one line.");
  if (new Set(lines.map((l) => l.requestItemId)).size !== lines.length) throw new BusinessError("A line appears twice in the dispatch.");
  for (const l of lines) {
    if (!Number.isInteger(l.quantity) || l.quantity < 0) throw new BusinessError("Issued quantities must be whole numbers.");
  }
  if (input.transportMode === "OTHER" && !cleanText(input.transportOther)) {
    throw new BusinessError("Describe the transport method", { transportOther: "Required" });
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const req = await tx.sampleRequest.findUnique({ where: { id: input.requestId }, include: { items: { include: itemInclude } } });
        if (!req) throw new BusinessError("Request not found");
        const date = isoToDbDate(input.dispatchDate);
        const dispatchNo = await nextNumber(tx, "DS", date.getUTCFullYear());
        const transport = normaliseTransport(input);
        const dispatch = await tx.dispatch.create({
          data: {
            dispatchNo,
            requestId: req.id,
            dispatchDate: date,
            ...transport,
            remarks: cleanText(input.remarks) || null,
            idempotencyKey: input.idempotencyKey,
          },
        });

        const byId = new Map(req.items.map((i) => [i.id, i]));
        for (const l of lines) {
          const item = byId.get(l.requestItemId);
          if (!item) throw new BusinessError("A dispatch line does not belong to this request.");
          const label = `${item.colour.name} ${item.size.value} ${item.thickness.value} ${item.finish.value}`;
          const upd = await tx.requestItem.updateMany({
            where: { id: item.id, issuedQty: { lte: item.quantity - l.quantity } },
            data: { issuedQty: { increment: l.quantity } },
          });
          if (upd.count !== 1) {
            const cur = await tx.requestItem.findUniqueOrThrow({ where: { id: item.id } });
            throw new BusinessError(
              `${label}: only ${cur.quantity - cur.issuedQty} piece(s) still to issue, but ${l.quantity} were entered.`,
            );
          }
          const stockItem = await tx.stockItem.findUnique({
            where: { colourId_sizeId_thicknessId_finishId: { colourId: item.colourId, sizeId: item.sizeId, thicknessId: item.thicknessId, finishId: item.finishId } },
            select: { id: true },
          });
          if (!stockItem) throw new BusinessError(`${label}: there is no stock of this combination.`);
          await moveStock(tx, {
            stockItemId: stockItem.id,
            type: "DEDUCTION",
            quantity: l.quantity,
            txnDate: date,
            dispatchId: dispatch.id,
            requestId: req.id,
            remarks: `${dispatchNo} for ${req.requestNo} (${req.customerName})`,
            label,
          });
          await tx.dispatchLine.create({ data: { dispatchId: dispatch.id, requestItemId: item.id, stockItemId: stockItem.id, quantity: l.quantity } });
        }

        const after = await tx.requestItem.findMany({ where: { requestId: req.id }, select: { quantity: true, issuedQty: true } });
        const fullyIssued = after.every((i) => i.issuedQty >= i.quantity);
        const reqData: Prisma.SampleRequestUpdateInput = {};
        if (transport.transportMode) Object.assign(reqData, transport);
        let statusChanged = false;
        if (input.markDispatched && fullyIssued && req.status !== "DISPATCHED") {
          reqData.status = "DISPATCHED";
          reqData.statusOther = null;
          statusChanged = true;
        }
        if (Object.keys(reqData).length) await tx.sampleRequest.update({ where: { id: req.id }, data: reqData });
        await audit(tx, "SampleRequest", req.id, "dispatch", {
          dispatchNo,
          lines: lines.length,
          pieces: lines.reduce((s, l) => s + l.quantity, 0),
          ...(statusChanged ? { status: [req.status, "DISPATCHED"] } : {}),
        });
        return { id: dispatch.id, dispatchNo, duplicate: false, statusChanged };
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    // Same idempotency key committed by a parallel submit: return that dispatch, deduct nothing.
    if ((e as { code?: string }).code === "P2002") {
      const again = await prisma.dispatch.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return { id: again.id, dispatchNo: again.dispatchNo, duplicate: true, statusChanged: false };
    }
    throw e;
  }
}

export async function getDispatchForPdf(dispatchId: string) {
  return prisma.dispatch.findUnique({
    where: { id: dispatchId },
    include: {
      request: true,
      lines: { include: { requestItem: { include: itemInclude } } },
    },
  });
}

// Sample requests: parent request (customer, salesperson, status, transport)
// and child lines (one colour + specification each).
//
// Availability is never stored — it is computed from the live stock balance
// every time a request is shown, so it is always current after any stock
// change or request edit.

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { RequestSource, RequestStatus, SampleRequest, TransportMode } from "@prisma/client";
import { lineAvailability, summariseAvailability, type LineAvailability } from "@/lib/domain/availability";
import { colourLabel } from "@/lib/domain/colours";
import { isoToDbDate, dbDateToIso, todayIso } from "@/lib/domain/dates";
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
  /** "NONE" = Live Status not set yet. */
  status?: RequestStatus | "NONE";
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

export async function listRequests(params: RequestListParams, opts: { stock?: boolean } = {}) {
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
  if (params.status) and.push({ status: params.status === "NONE" ? null : params.status });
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
              ? [{ status: { sort: dir, nulls: dir === "asc" ? "first" : "last" } }, { createdAt: "desc" }]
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
  // Live stock of every specification of the colours on this page: each line's verdict and its same-colour alternatives.
  const stockLines = opts.stock === false ? [] : await colourStockLines(rows.flatMap((r) => r.items.map((i) => i.colourId)));
  return { rows, total: count, page, pageSize, stockLines, stockCheckedAt: new Date().toISOString() };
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
  /** null = not set yet. */
  status: RequestStatus | null;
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

/** Checks and writes the request-level fields inside the caller's transaction; true when something changed (and was audited). */
async function applyRequestFields(tx: Tx, before: SampleRequest, u: RequestUpdate): Promise<boolean> {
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
  if (Object.keys(changes).length === 0) return false;
  await tx.sampleRequest.update({ where: { id: before.id }, data });
  await audit(tx, "SampleRequest", before.id, "update", changes as Prisma.InputJsonValue);
  return true;
}

/**
 * Locks one request for the rest of the transaction. Every transaction that
 * changes a request, its lines or its dispatches takes this lock FIRST, so they
 * run one after another for the same request (always in the same lock order, so
 * they can't deadlock). That keeps a line from changing colour / spec while a
 * dispatch for it is being recorded, and the other way round.
 */
async function lockRequest(tx: Tx, requestId: string) {
  await tx.$queryRaw`SELECT id FROM sample_requests WHERE id = ${requestId} FOR UPDATE`;
}

export async function updateRequest(id: string, u: RequestUpdate) {
  return prisma.$transaction(async (tx) => {
    await lockRequest(tx, id);
    const before = await tx.sampleRequest.findUnique({ where: { id } });
    if (!before) throw new BusinessError("Request not found");
    return { changed: await applyRequestFields(tx, before, u) };
  });
}

export type RequestEditLine = {
  /** null for a line added in the dialog. */
  id: string | null;
  colourId: string;
  size: string;
  thickness: string;
  finish: string;
  quantity: number;
  remarks: string | null;
};

export type RequestEdit = RequestUpdate & {
  /** Every colour line, in the order they should be numbered (1, 2, 3 …). Lines left out are removed. */
  lines: RequestEditLine[];
  /** The line ids the dialog was opened with: if lines were added or removed elsewhere since, nothing is saved. */
  knownLineIds: string[];
};

/**
 * Saves the whole request from the Edit dialog in ONE transaction: request
 * fields plus colour lines changed, added and removed. Every check runs before
 * anything is written, so a rejected save changes nothing.
 *
 * Stock is never touched here (it only moves when a dispatch is recorded), so
 * availability simply follows the new lines. Lines with issued pieces are tied
 * to stock movements: their colour and specification stay as they are, their
 * quantity can't drop below what was issued, and they can't be removed.
 */
export async function editRequest(id: string, e: RequestEdit) {
  return prisma.$transaction(
    async (tx) => {
      // Lock the request first: a dispatch recorded at the same moment waits for this save, and we read settled issued quantities.
      await lockRequest(tx, id);
      const before = await tx.sampleRequest.findUnique({ where: { id }, include: { items: { include: itemInclude, orderBy: { lineNo: "asc" } } } });
      if (!before) throw new BusinessError("Request not found");
      const known = new Set(e.knownLineIds);
      if (before.items.length !== known.size || before.items.some((i) => !known.has(i.id))) {
        throw new BusinessError("This request's colour lines were changed elsewhere since you opened it. Close the dialog and open it again to see the latest.");
      }
      if (e.lines.length === 0) {
        throw new BusinessError("A request needs at least one colour line. To remove it completely, delete the request.", { lines: "Add at least one colour line" });
      }

      const byId = new Map(before.items.map((i) => [i.id, i]));
      const keptIds = new Set<string>();
      for (const l of e.lines) {
        if (!l.id) continue;
        if (!byId.has(l.id)) throw new BusinessError("A colour line doesn't belong to this request. Close the dialog and open it again.");
        if (keptIds.has(l.id)) throw new BusinessError("A colour line appears twice.");
        keptIds.add(l.id);
      }
      const colourIds = Array.from(new Set(e.lines.map((l) => l.colourId)));
      const colours = await tx.colour.findMany({ where: { id: { in: colourIds } }, select: { id: true, name: true } });
      if (colours.length !== colourIds.length) throw new BusinessError("One of the selected colours no longer exists. Refresh and pick again.");
      const colourName = new Map(colours.map((c) => [c.id, c.name]));

      // ── Check every line before writing anything ──
      const planned: { n: number; line: RequestEditLine; combo: Combo; spec: { size: string; thickness: string; finish: string }; existing: (typeof before.items)[number] | null; specChanged: boolean }[] = [];
      const seen = new Map<string, number>();
      for (const [idx, l] of e.lines.entries()) {
        const n = idx + 1;
        const size = await resolveSpecText(tx, "SIZE", l.size, `lines.${idx}.size`);
        const thickness = await resolveSpecText(tx, "THICKNESS", l.thickness, `lines.${idx}.thickness`);
        const finish = await resolveSpecText(tx, "FINISH", l.finish, `lines.${idx}.finish`);
        const combo = { colourId: l.colourId, sizeId: size.id, thicknessId: thickness.id, finishId: finish.id };
        const key = comboOf(combo);
        const twin = seen.get(key);
        if (twin) {
          throw new BusinessError(`Lines ${twin} and ${n} have the same colour, size, thickness and finish. Combine them into one line.`, {
            [`lines.${idx}.colourId`]: `Same as line ${twin}`,
          });
        }
        seen.set(key, n);
        if (!Number.isInteger(l.quantity) || l.quantity <= 0) {
          throw new BusinessError(`Line ${n}: quantity must be a whole number above zero.`, { [`lines.${idx}.quantity`]: "Invalid" });
        }
        const existing = l.id ? byId.get(l.id)! : null;
        const specChanged = !!existing && comboOf(existing) !== key;
        if (existing && existing.issuedQty > 0) {
          if (specChanged) {
            throw new BusinessError(`Line ${n}: colour and specification can't change after pieces were issued against it.`, { [`lines.${idx}.colourId`]: "Locked: pieces issued" });
          }
          if (l.quantity < existing.issuedQty) {
            throw new BusinessError(`Line ${n}: quantity can't be less than the ${existing.issuedQty} already issued.`, { [`lines.${idx}.quantity`]: `Min ${existing.issuedQty}` });
          }
        }
        planned.push({ n, line: l, combo, spec: { size: size.spec.value, thickness: thickness.spec.value, finish: finish.spec.value }, existing, specChanged });
      }
      const removed = before.items.filter((i) => !keptIds.has(i.id));
      const issuedRemoved = removed.find((i) => i.issuedQty > 0);
      if (issuedRemoved) {
        throw new BusinessError(`Line ${issuedRemoved.lineNo} (${issuedRemoved.colour.name}) has issued pieces, so it can't be removed.`);
      }

      // ── Write ──
      const fieldsChanged = await applyRequestFields(tx, before, e);
      const remarksOf = (l: RequestEditLine) => cleanText(l.remarks) || null;
      const linesTouched =
        removed.length > 0 ||
        planned.some(
          (p) => !p.existing || p.specChanged || p.existing.lineNo !== p.n || p.existing.quantity !== p.line.quantity || (p.existing.remarks ?? null) !== remarksOf(p.line),
        );
      if (!linesTouched) return { changed: fieldsChanged };

      // Lines that go, and lines whose colour / spec changes (re-created below with a fresh snapshot). None has issued pieces.
      const dropIds = [...removed.map((i) => i.id), ...planned.filter((p) => p.specChanged).map((p) => p.existing!.id)];
      if (dropIds.length) await tx.requestItem.deleteMany({ where: { id: { in: dropIds } } });
      // Free the line numbers, then number the lines 1, 2, 3 … in the dialog's order (numbers are unique per request).
      await tx.$executeRaw`UPDATE request_items SET line_no = -line_no WHERE request_id = ${id}`;
      const fresh = planned.filter((p) => !p.existing || p.specChanged).map((p) => p.combo);
      const snapshot = fresh.length ? await entrySnapshots(tx, fresh) : null;
      let added = 0;
      for (const p of planned) {
        const remarks = remarksOf(p.line);
        const ex = p.existing;
        if (ex && !p.specChanged) {
          await tx.requestItem.update({ where: { id: ex.id }, data: { lineNo: p.n, quantity: p.line.quantity, remarks } });
          if (ex.quantity !== p.line.quantity || (ex.remarks ?? null) !== remarks) {
            await audit(tx, "SampleRequest", id, "edit-line", {
              line: p.n,
              before: { colour: ex.colour.name, size: ex.size.value, thickness: ex.thickness.value, finish: ex.finish.value, quantity: ex.quantity },
              after: { colour: ex.colour.name, size: ex.size.value, thickness: ex.thickness.value, finish: ex.finish.value, quantity: p.line.quantity },
            });
          }
          continue;
        }
        await tx.requestItem.create({
          data: { requestId: id, lineNo: p.n, ...p.combo, quantity: p.line.quantity, remarks, sourceRow: ex?.sourceRow ?? null, ...snapshot!(p.combo) },
        });
        if (ex) {
          await audit(tx, "SampleRequest", id, "edit-line", {
            line: p.n,
            before: { colour: ex.colour.name, size: ex.size.value, thickness: ex.thickness.value, finish: ex.finish.value, quantity: ex.quantity },
            after: { colour: colourName.get(p.combo.colourId) ?? "", ...p.spec, quantity: p.line.quantity },
          });
        } else added++;
      }
      for (const i of removed) await audit(tx, "SampleRequest", id, "remove-line", { line: i.lineNo, colour: i.colour.name, quantity: i.quantity });
      if (added) await audit(tx, "SampleRequest", id, "add-lines", { count: added });
      return { changed: true };
    },
    { timeout: 60_000 },
  );
}

/** Quick inline update from the management table (status / transport / remarks). */
export async function patchRequest(id: string, patch: Partial<RequestUpdate>) {
  const before = await prisma.sampleRequest.findUnique({ where: { id } });
  if (!before) throw new BusinessError("Request not found");
  return updateRequest(id, {
    requestDate: patch.requestDate ?? dbDateToIso(before.requestDate),
    customerName: patch.customerName ?? before.customerName,
    salesperson: patch.salesperson ?? before.salesperson,
    status: patch.status !== undefined ? patch.status : before.status,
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
    const owner = await tx.requestItem.findUnique({ where: { id: itemId }, select: { requestId: true } });
    if (!owner) throw new BusinessError("Line not found");
    await lockRequest(tx, owner.requestId);
    // Read under the lock: issued pieces are settled, so a line can't change spec while a dispatch is being recorded for it.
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
    await lockRequest(tx, requestId);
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
    const owner = await tx.requestItem.findUnique({ where: { id: itemId }, select: { requestId: true } });
    if (!owner) throw new BusinessError("Line not found");
    await lockRequest(tx, owner.requestId);
    const item = await tx.requestItem.findUnique({ where: { id: itemId }, include: { colour: true, request: { include: { _count: { select: { items: true } } } } } });
    if (!item) throw new BusinessError("Line not found");
    if (item.issuedQty > 0) throw new BusinessError("This line has issued pieces and can't be removed.");
    if (item.request._count.items <= 1) throw new BusinessError("A request must keep at least one line. Delete the request instead.");
    await tx.requestItem.delete({ where: { id: itemId } });
    await renumberLines(tx, item.requestId);
    await audit(tx, "SampleRequest", item.requestId, "remove-line", { line: item.lineNo, colour: item.colour.name, quantity: item.quantity });
    return item.requestId;
  });
}

/** Numbers a request's lines 1, 2, 3 … in their current order, closing the gap a removed line leaves. */
async function renumberLines(tx: Tx, requestId: string) {
  // Two steps, so no two lines hold the same number part-way (line numbers are unique per request).
  await tx.$executeRaw`UPDATE request_items SET line_no = -line_no WHERE request_id = ${requestId}`;
  await tx.$executeRaw`
    UPDATE request_items AS i SET line_no = n.rn
    FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY line_no DESC) AS rn FROM request_items WHERE request_id = ${requestId}) AS n
    WHERE i.id = n.id`;
}

/** What happens to stock already issued for a request that is deleted. */
export type DeleteStock = "KEEP" | "RETURN";

/**
 * Deletes a request with all its colour lines.
 *
 * When samples were already issued (dispatches recorded), the caller must say
 * what happens to that stock — the In-charge knows whether the samples left:
 * - KEEP: the samples were sent, so stock stays deducted;
 * - RETURN: the dispatch was a mistake, so each issued piece goes back into
 *   stock as an "adjustment in" entry in the ledger.
 * The dispatches go with the request. The stock ledger keeps every row (it is
 * the stock history and its balances chain together); rows that pointed at the
 * deleted request or dispatches are unlinked and their text notes the deletion.
 */
export async function deleteRequest(id: string, stock?: DeleteStock) {
  return prisma.$transaction(
    async (tx) => {
      // A dispatch being recorded at the same moment waits for this, then fails cleanly because the request is gone.
      await lockRequest(tx, id);
      const r = await tx.sampleRequest.findUnique({
        where: { id },
        include: {
          _count: { select: { items: true } },
          dispatches: { include: { lines: { include: { requestItem: { include: itemInclude } } } }, orderBy: { createdAt: "asc" } },
        },
      });
      if (!r) throw new BusinessError("Request not found");
      const issued = r.dispatches.flatMap((d) => d.lines.map((l) => ({ ...l, dispatchNo: d.dispatchNo })));
      const pieces = issued.reduce((s, l) => s + l.quantity, 0);
      const dispatchIds = r.dispatches.map((d) => d.id);
      if (dispatchIds.length > 0 && stock !== "KEEP" && stock !== "RETURN") {
        throw new BusinessError(
          `${pieces} pcs were already issued from stock for ${r.requestNo}. Choose whether stock stays as it is or the pieces go back into stock.`,
        );
      }

      if (dispatchIds.length > 0 && stock === "RETURN") {
        const today = isoToDbDate(todayIso());
        for (const l of issued) {
          const i = l.requestItem;
          await moveStock(tx, {
            stockItemId: l.stockItemId,
            type: "ADJUSTMENT_IN",
            quantity: l.quantity,
            txnDate: today,
            remarks: `Returned to stock: ${l.dispatchNo} for ${r.requestNo} (${r.customerName}) was recorded by mistake`,
            label: `${i.colour.name} ${i.size.value} ${i.thickness.value} ${i.finish.value}`,
          });
        }
      }

      // Unlink the ledger rows from what is being deleted; their text keeps the story.
      const note = `request ${r.requestNo} deleted`;
      await tx.$executeRaw`
        UPDATE stock_transactions
        SET request_id = NULL, dispatch_id = NULL, remarks = CONCAT_WS(' · ', NULLIF(remarks, ''), ${note})
        WHERE request_id = ${id} ${dispatchIds.length ? Prisma.sql`OR dispatch_id IN (${Prisma.join(dispatchIds)})` : Prisma.empty}`;
      if (dispatchIds.length) {
        await tx.dispatchLine.deleteMany({ where: { dispatchId: { in: dispatchIds } } });
        await tx.dispatch.deleteMany({ where: { id: { in: dispatchIds } } });
      }
      await tx.sampleRequest.delete({ where: { id } }); // colour lines go with it (cascade)
      await audit(tx, "SampleRequest", id, "delete", {
        requestNo: r.requestNo,
        customer: r.customerName,
        salesperson: r.salesperson,
        lines: r._count.items,
        ...(dispatchIds.length
          ? { dispatches: r.dispatches.map((d) => d.dispatchNo).join(", "), pieces, stock: stock === "RETURN" ? "returned to stock" : "kept as issued" }
          : {}),
      });
      return { requestNo: r.requestNo, pieces: dispatchIds.length ? pieces : 0, stock: dispatchIds.length ? (stock as DeleteStock) : null };
    },
    { timeout: 60_000 },
  );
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
 * - The request is locked first (see lockRequest), so a repeated submit waits
 *   for the first one, then hits the unique idempotency key before any stock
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
        // Edits, deletes and other dispatches of this request wait for this one (and it for them): the lines read below can't change underneath it.
        await lockRequest(tx, input.requestId);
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

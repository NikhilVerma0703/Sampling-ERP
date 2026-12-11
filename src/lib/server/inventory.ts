// Inventory: stock balances, additions, adjustments and the ledger.
//
// Rules:
// - The balance of a combination changes ONLY through moveStock(), which writes
//   the StockTransaction row in the same DB transaction.
// - A deduction is a conditional UPDATE ("… WHERE quantity >= n"), so two
//   simultaneous issues can never take the same pieces, and the CHECK
//   constraint stops a negative balance even if this code were bypassed.

import type { Prisma, StockEntryKind, StockTxnType } from "@prisma/client";
import { colourLabel } from "@/lib/domain/colours";
import { isoToDbDate } from "@/lib/domain/dates";
import { catalogueCompare, numberStockGroups, type CatalogueKey, type StockGroup } from "@/lib/domain/stock-groups";
import { validateStockRows, type StockRowInput } from "@/lib/domain/stock-rows";
import { audit } from "./audit";
import { colourMatcher } from "./colours";
import { nextNumber } from "./counters";
import { prisma, type Tx } from "./db";
import { BusinessError } from "./result";
import { listSpecOptions, resolveSpec } from "./specs";

export async function findOrCreateStockItem(
  tx: Tx,
  ids: { colourId: string; sizeId: string; thicknessId: string; finishId: string },
): Promise<string> {
  const where = { colourId_sizeId_thicknessId_finishId: ids };
  const found = await tx.stockItem.findUnique({ where, select: { id: true } });
  if (found) return found.id;
  await tx.stockItem.createMany({ data: [{ ...ids, quantity: 0 }], skipDuplicates: true });
  return (await tx.stockItem.findUniqueOrThrow({ where, select: { id: true } })).id;
}

export type Movement = {
  stockItemId: string;
  type: StockTxnType;
  quantity: number;
  txnDate: Date;
  stockEntryId?: string;
  dispatchId?: string;
  requestId?: string;
  remarks?: string | null;
  /** Used in the error message when stock is short. */
  label?: string;
};

export async function moveStock(tx: Tx, m: Movement): Promise<{ balanceAfter: number }> {
  if (!Number.isInteger(m.quantity) || m.quantity <= 0) throw new BusinessError("Quantity must be a whole number above zero");
  const outgoing = m.type === "DEDUCTION" || m.type === "ADJUSTMENT_OUT";
  const delta = outgoing ? -m.quantity : m.quantity;

  if (outgoing) {
    const res = await tx.stockItem.updateMany({
      where: { id: m.stockItemId, quantity: { gte: m.quantity } },
      data: { quantity: { decrement: m.quantity } },
    });
    if (res.count !== 1) {
      const cur = await tx.stockItem.findUnique({ where: { id: m.stockItemId }, select: { quantity: true } });
      throw new BusinessError(
        `Not enough stock${m.label ? ` for ${m.label}` : ""}: ${cur?.quantity ?? 0} available, ${m.quantity} needed.`,
      );
    }
  } else {
    await tx.stockItem.update({ where: { id: m.stockItemId }, data: { quantity: { increment: m.quantity } } });
  }
  // Our UPDATE holds the row lock until commit, so this read is our own result.
  const after = await tx.stockItem.findUniqueOrThrow({ where: { id: m.stockItemId }, select: { quantity: true } });
  await tx.stockTransaction.create({
    data: {
      stockItemId: m.stockItemId,
      type: m.type,
      quantity: m.quantity,
      delta,
      balanceBefore: after.quantity - delta,
      balanceAfter: after.quantity,
      txnDate: m.txnDate,
      stockEntryId: m.stockEntryId,
      dispatchId: m.dispatchId,
      requestId: m.requestId,
      remarks: m.remarks ?? null,
    },
  });
  return { balanceAfter: after.quantity };
}

export type StockEntryInput = {
  kind: StockEntryKind;
  entryDate: string;
  reference?: string | null;
  remarks?: string | null;
  rows: StockRowInput[];
  file?: { name: string; hash: string };
};

/**
 * Saves a stock entry (opening stock, addition or adjustment). All rows are
 * validated first; if any row is invalid nothing is saved.
 */
export async function createStockEntry(input: StockEntryInput) {
  if (input.rows.length === 0) throw new BusinessError("Add at least one line");
  if (input.rows.length > 2000) throw new BusinessError("At most 2,000 lines per entry");
  const matcher = await colourMatcher();
  const specs = await listSpecOptions();
  const results = validateStockRows(
    input.rows.map((r) => ({ ...r, direction: input.kind === "ADJUSTMENT" ? r.direction ?? "IN" : "IN" })),
    { matcher, knownSpecs: new Set(specs.map((s) => `${s.kind}|${s.valueKey}`)) },
  );
  const bad = results.filter((r) => r.errors.length > 0);
  if (bad.length) {
    throw new BusinessError(
      `${bad.length} line(s) need correction: ` +
        bad.slice(0, 5).map((b) => `row ${b.rowNumber} – ${b.errors[0].message}`).join("; "),
    );
  }
  if (input.kind === "ADJUSTMENT" && results.some((r) => !r.values?.remarks) && !input.remarks) {
    throw new BusinessError("Adjustments need a reason — fill the entry remarks or each line's remarks.");
  }

  return prisma.$transaction(
    async (tx) => {
      if (input.file) {
        const dup = await tx.stockEntry.findUnique({ where: { fileHash: input.file.hash } });
        if (dup) throw new BusinessError(`This file was already imported as ${dup.entryNo}.`);
      }
      const date = isoToDbDate(input.entryDate);
      const entryNo = await nextNumber(tx, "SE", date.getUTCFullYear());
      const entry = await tx.stockEntry.create({
        data: {
          entryNo,
          kind: input.kind,
          entryDate: date,
          reference: input.reference || null,
          remarks: input.remarks || null,
          fileHash: input.file?.hash ?? null,
          fileName: input.file?.name ?? null,
        },
      });
      let added = 0, removed = 0;
      for (const r of results) {
        const v = r.values!;
        const [sizeId, thicknessId, finishId] = [
          await resolveSpec(tx, "SIZE", v.size),
          await resolveSpec(tx, "THICKNESS", v.thickness),
          await resolveSpec(tx, "FINISH", v.finish),
        ];
        const stockItemId = await findOrCreateStockItem(tx, { colourId: v.colour.id, sizeId, thicknessId, finishId });
        const type: StockTxnType =
          input.kind === "ADJUSTMENT" ? (v.direction === "OUT" ? "ADJUSTMENT_OUT" : "ADJUSTMENT_IN") : "ADDITION";
        await moveStock(tx, {
          stockItemId,
          type,
          quantity: v.quantity,
          txnDate: date,
          stockEntryId: entry.id,
          remarks: v.remarks ?? input.remarks ?? null,
          label: `${colourLabel(v.colour)} ${v.size.value} ${v.thickness.value} ${v.finish.value}`,
        });
        if (type === "ADJUSTMENT_OUT") removed += v.quantity;
        else added += v.quantity;
      }
      await audit(tx, "StockEntry", entry.id, "create", { entryNo, kind: input.kind, lines: results.length, added, removed });
      return { id: entry.id, entryNo, lines: results.length, added, removed };
    },
    { timeout: 120_000 },
  );
}

// ─────────────────────────────── Queries ───────────────────────────────

export type StockListParams = {
  q?: string;
  seriesId?: string;
  colourId?: string;
  sizeId?: string;
  thicknessId?: string;
  finishId?: string;
  stock?: "in" | "out" | "short";
  /** A column to sort by. Without one the list is in catalogue order, grouped and numbered. */
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  /** Every matching row, no paging (exports). */
  all?: boolean;
};

export type StockRow = {
  id: string;
  colourId: string;
  seriesName: string;
  code: string | null;
  colourName: string;
  colourStatus: "ACTIVE" | "DISCONTINUED";
  size: string;
  thickness: string;
  finish: string;
  quantity: number;
  /** Un-issued quantity on open (status not set / Pending / Other) requests for this exact combination. */
  openDemand: number;
  /** quantity − openDemand (can be negative = shortage against open requests). */
  free: number;
  /** Lifetime demand: every piece ever requested for this exact combination, on requests of any status. */
  totalRequested: number;
  /** How many requests asked for this combination (each request has it on at most one line). */
  requestCount: number;
  updatedAt: Date;
  /** Series / colour / size numbering and totals (catalogue order only). */
  group?: StockGroup;
};

/** Open demand per combination key "colourId|sizeId|thicknessId|finishId". */
export async function openDemandMap(db: Tx = prisma, excludeRequestId?: string): Promise<Map<string, { qty: number; requests: number }>> {
  const rows = await db.$queryRaw<{ k: string; qty: bigint; requests: bigint }[]>`
    SELECT i.colour_id || '|' || i.size_id || '|' || i.thickness_id || '|' || i.finish_id AS k,
           SUM(i.quantity - i.issued_qty) AS qty,
           COUNT(DISTINCT i.request_id) AS requests
    FROM request_items i
    JOIN sample_requests r ON r.id = i.request_id
    WHERE (r.status IS NULL OR r.status IN ('PENDING', 'OTHER')) AND i.quantity > i.issued_qty
      AND (${excludeRequestId ?? null}::text IS NULL OR r.id <> ${excludeRequestId ?? null}::text)
    GROUP BY 1`;
  return new Map(rows.map((r) => [r.k, { qty: Number(r.qty), requests: Number(r.requests) }]));
}

/**
 * Lifetime demand per combination key "colourId|sizeId|thicknessId|finishId": the
 * quantity requested on every request line, whatever the request's Live Status
 * (not set, Pending, Completed, Dispatched, Other). A request has a combination on
 * at most one line (unique per request), so nothing is counted twice.
 */
export async function requestedTotalsMap(db: Tx = prisma): Promise<Map<string, { qty: number; requests: number }>> {
  const rows = await db.$queryRaw<{ k: string; qty: bigint; requests: bigint }[]>`
    SELECT i.colour_id || '|' || i.size_id || '|' || i.thickness_id || '|' || i.finish_id AS k,
           SUM(i.quantity) AS qty,
           COUNT(DISTINCT i.request_id) AS requests
    FROM request_items i
    GROUP BY 1`;
  return new Map(rows.map((r) => [r.k, { qty: Number(r.qty), requests: Number(r.requests) }]));
}

export async function listStock(params: StockListParams) {
  const pageSize = Math.min(Math.max(params.pageSize ?? 25, 10), 200);
  const page = Math.max(params.page ?? 1, 1);
  const where: Prisma.StockItemWhereInput = {};
  const and: Prisma.StockItemWhereInput[] = [];
  if (params.q) {
    const q = params.q.trim();
    and.push({
      OR: [
        { colour: { name: { contains: q, mode: "insensitive" } } },
        { colour: { code: { contains: q, mode: "insensitive" } } },
        { colour: { series: { name: { contains: q, mode: "insensitive" } } } },
      ],
    });
  }
  if (params.seriesId) and.push({ colour: { seriesId: params.seriesId } });
  if (params.colourId) and.push({ colourId: params.colourId });
  if (params.sizeId) and.push({ sizeId: params.sizeId });
  if (params.thicknessId) and.push({ thicknessId: params.thicknessId });
  if (params.finishId) and.push({ finishId: params.finishId });
  if (params.stock === "in") and.push({ quantity: { gt: 0 } });
  if (params.stock === "out") and.push({ quantity: 0 });
  if (and.length) where.AND = and;

  const dir = params.dir === "desc" ? "desc" : "asc";
  const SORTS: Record<string, Prisma.StockItemOrderByWithRelationInput[]> = {
    quantity: [{ quantity: dir }],
    updatedAt: [{ updatedAt: dir }],
    code: [{ colour: { code: dir } }],
    size: [{ size: { value: dir } }],
    colour: [{ colour: { name: dir } }],
  };
  // Catalogue order (Series → Colour → Size → Thickness → Finish) is numbered across
  // the whole filtered list, so it is sorted here and paged afterwards.
  const sortBy = params.sort ? SORTS[params.sort] : undefined;
  const grouped = !sortBy;

  const include = {
    colour: { include: { series: true } },
    size: true,
    thickness: true,
    finish: true,
  } as const;

  // "short" depends on open demand, so it is filtered after loading.
  const computed = params.stock === "short";
  const pageInDb = !grouped && !computed && !params.all;
  const [found, total, demand, requested] = await Promise.all([
    prisma.stockItem.findMany({ where, include, orderBy: sortBy, ...(pageInDb ? { skip: (page - 1) * pageSize, take: pageSize } : {}) }),
    pageInDb ? prisma.stockItem.count({ where }) : Promise.resolve(0),
    openDemandMap(),
    requestedTotalsMap(),
  ]);
  const key = (s: (typeof found)[number]): CatalogueKey => ({
    seriesOrder: s.colour.series.sortOrder,
    seriesName: s.colour.series.name,
    code: s.colour.code,
    colourName: s.colour.name,
    colourId: s.colourId,
    sizeOrder: s.size.sortOrder,
    size: s.size.value,
    thicknessOrder: s.thickness.sortOrder,
    thickness: s.thickness.value,
    finishOrder: s.finish.sortOrder,
    finish: s.finish.value,
  });
  const items = grouped ? found.sort((a, b) => catalogueCompare(key(a), key(b))) : found;

  let rows: StockRow[] = items.map((s) => {
    const k = `${s.colourId}|${s.sizeId}|${s.thicknessId}|${s.finishId}`;
    const d = demand.get(k)?.qty ?? 0;
    const asked = requested.get(k);
    return {
      id: s.id,
      colourId: s.colourId,
      seriesName: s.colour.series.name,
      code: s.colour.code,
      colourName: s.colour.name,
      colourStatus: s.colour.status,
      size: s.size.value,
      thickness: s.thickness.value,
      finish: s.finish.value,
      quantity: s.quantity,
      openDemand: d,
      free: s.quantity - d,
      totalRequested: asked?.qty ?? 0,
      requestCount: asked?.requests ?? 0,
      updatedAt: s.updatedAt,
    };
  });
  if (computed) rows = rows.filter((r) => r.free < 0);
  if (grouped) rows = numberStockGroups(rows);
  if (pageInDb) return { rows, total, page, pageSize, grouped };
  return { rows: params.all ? rows : rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, grouped };
}

export type TxnListParams = {
  q?: string;
  type?: StockTxnType;
  from?: string;
  to?: string;
  stockItemId?: string;
  requestId?: string;
  page?: number;
  pageSize?: number;
};

export async function listTransactions(params: TxnListParams) {
  const pageSize = Math.min(Math.max(params.pageSize ?? 50, 10), 200);
  const page = Math.max(params.page ?? 1, 1);
  const and: Prisma.StockTransactionWhereInput[] = [];
  if (params.type) and.push({ type: params.type });
  if (params.stockItemId) and.push({ stockItemId: params.stockItemId });
  if (params.requestId) and.push({ requestId: params.requestId });
  if (params.from) and.push({ txnDate: { gte: isoToDbDate(params.from) } });
  if (params.to) and.push({ txnDate: { lte: isoToDbDate(params.to) } });
  if (params.q) {
    const q = params.q.trim();
    and.push({
      OR: [
        { stockItem: { colour: { name: { contains: q, mode: "insensitive" } } } },
        { stockItem: { colour: { code: { contains: q, mode: "insensitive" } } } },
        { request: { requestNo: { contains: q, mode: "insensitive" } } },
        { stockEntry: { entryNo: { contains: q, mode: "insensitive" } } },
        { dispatch: { dispatchNo: { contains: q, mode: "insensitive" } } },
        { remarks: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.StockTransactionWhereInput = and.length ? { AND: and } : {};
  const [rows, total] = await Promise.all([
    prisma.stockTransaction.findMany({
      where,
      include: {
        stockItem: { include: { colour: { include: { series: true } }, size: true, thickness: true, finish: true } },
        request: { select: { id: true, requestNo: true, customerName: true } },
        stockEntry: { select: { id: true, entryNo: true, kind: true, reference: true } },
        dispatch: { select: { id: true, dispatchNo: true } },
      },
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.stockTransaction.count({ where }),
  ]);
  return { rows, total, page, pageSize };
}

export type RequestHistoryLine = {
  requestId: string;
  requestNo: string;
  requestDate: Date;
  customerName: string;
  salesperson: string;
  quantity: number;
};

/**
 * Every request ever made for one stock combination (Series + Colour + Size +
 * Thickness + Finish), whatever its Live Status: newest request first. The
 * Complete Details page of Total Requested Qty on Stock Balance.
 */
export async function getRequestHistory(stockItemId: string) {
  const item = await getStockItem(stockItemId);
  if (!item) return null;
  const lines = await prisma.requestItem.findMany({
    where: { colourId: item.colourId, sizeId: item.sizeId, thicknessId: item.thicknessId, finishId: item.finishId },
    select: { quantity: true, request: { select: { id: true, requestNo: true, requestDate: true, customerName: true, salesperson: true } } },
    orderBy: [{ request: { requestDate: "desc" } }, { request: { requestNo: "desc" } }],
  });
  const rows: RequestHistoryLine[] = lines.map((l) => ({
    requestId: l.request.id,
    requestNo: l.request.requestNo,
    requestDate: l.request.requestDate,
    customerName: l.request.customerName,
    salesperson: l.request.salesperson,
    quantity: l.quantity,
  }));
  return { item, rows, total: rows.reduce((sum, r) => sum + r.quantity, 0) };
}

/** "AURORA → ECHO WHITE → 5×10 → 20MM → POLISH": a combination in one line. */
export function combinationTitle(item: NonNullable<Awaited<ReturnType<typeof getStockItem>>>): string {
  return [item.colour.series.name, item.colour.name, item.size.value, item.thickness.value, item.finish.value].join(" → ").toUpperCase();
}

export async function getStockItem(id: string) {
  return prisma.stockItem.findUnique({
    where: { id },
    include: { colour: { include: { series: true } }, size: true, thickness: true, finish: true },
  });
}

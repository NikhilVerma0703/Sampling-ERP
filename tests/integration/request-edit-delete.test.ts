// Editing a whole request from the All Requests table and deleting requests:
// nothing half-saved, line numbers stay 1, 2, 3 …, and stock is only ever
// moved on purpose (never by an edit; on delete only when the In-charge says
// the issued pieces go back).

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { createColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry } from "@/lib/server/inventory";
import { BusinessError } from "@/lib/server/result";
import {
  createDispatch,
  createRequest,
  deleteRequest,
  deleteRequestItem,
  editRequest,
  type RequestEdit,
  type RequestEditLine,
} from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const T20 = spec(normaliseThickness("20mm"));
const POLISH = spec(normaliseFinish("Polish"));
const TODAY = "2026-12-03";

let echo: { id: string }, alab: { id: string }, ash: { id: string };

async function wipe() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
}

async function addStock(colourText: string, size: string, qty: number) {
  return createStockEntry({
    kind: "RECEIPT",
    entryDate: TODAY,
    rows: [{ rowNumber: 1, colourText, size, thickness: "20mm", finish: "Polish", quantity: String(qty), remarks: "" }],
  });
}

async function onHand(colourId: string, size: string) {
  const item = await prisma.stockItem.findFirst({ where: { colourId, size: { valueKey: spec(normaliseSize(size)).key } } });
  return item?.quantity ?? 0;
}

/** A request with one line per [colourId, size, qty]. */
async function newRequest(lines: [string, string, number][]) {
  const r = await createRequest({
    requestDate: TODAY,
    customerName: "Acme Kitchens",
    salesperson: "Ravi",
    source: "FORM",
    lines: lines.map(([colourId, size, quantity]) => ({ colourId, size: spec(normaliseSize(size)), thickness: T20, finish: POLISH, quantity })),
  });
  return { id: r.id, requestNo: r.requestNo, items: await items(r.id) };
}

const items = (requestId: string) =>
  prisma.requestItem.findMany({ where: { requestId }, orderBy: { lineNo: "asc" }, include: { colour: true, size: true } });

async function dispatch(requestId: string, lines: { requestItemId: string; quantity: number }[]) {
  return createDispatch({
    requestId,
    idempotencyKey: crypto.randomUUID(),
    dispatchDate: TODAY,
    transportMode: "COURIER",
    trackingNumber: "BLU123",
    handPersonName: null,
    transportOther: null,
    remarks: null,
    lines,
    markDispatched: false,
  });
}

/** The Edit dialog's payload for a request as it stands, with optional overrides. */
async function editInput(requestId: string, patch: Partial<RequestEdit> = {}): Promise<RequestEdit> {
  const r = await prisma.sampleRequest.findUniqueOrThrow({ where: { id: requestId } });
  const current = await items(requestId);
  const lines: RequestEditLine[] = current.map((i) => ({ id: i.id, colourId: i.colourId, size: i.size.value, thickness: "20mm", finish: "Polish", quantity: i.quantity, remarks: i.remarks }));
  return {
    requestDate: TODAY,
    customerName: r.customerName,
    salesperson: r.salesperson,
    status: r.status,
    statusOther: r.statusOther,
    transportMode: r.transportMode,
    trackingNumber: r.trackingNumber,
    handPersonName: r.handPersonName,
    transportOther: r.transportOther,
    remarks: r.remarks,
    lines,
    knownLineIds: current.map((i) => i.id),
    ...patch,
  };
}

const stockSnapshot = () => prisma.stockItem.findMany({ select: { id: true, quantity: true }, orderBy: { id: "asc" } });

beforeAll(async () => {
  await prisma.$connect();
});

beforeEach(async () => {
  await wipe();
  await ensureStandardSpecs();
  echo = await createColour(prisma, { seriesName: "Aurora", code: "1001", name: "Echo White" });
  alab = await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
  ash = await createColour(prisma, { seriesName: "Nebula", code: "3004", name: "Ash" });
});

describe("editing a whole request", () => {
  it("saves fields and every line change together, numbering lines 1, 2, 3 … without touching stock", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest([
      [echo.id, "5x10", 4],
      [alab.id, "5x10", 2],
      [ash.id, "8x12", 3],
    ]);
    const stockBefore = await stockSnapshot();
    const base = await editInput(r.id);
    const [l1, , l3] = base.lines;
    const res = await editRequest(r.id, {
      ...base,
      customerName: "Acme Kitchens Pvt Ltd",
      status: "PENDING",
      transportMode: "BY_HAND",
      handPersonName: "Suresh",
      remarks: "Call before sending",
      lines: [
        { ...l1, quantity: 6, remarks: "Rush" }, // quantity + remarks
        // line 2 (Alabaster) removed
        { ...l3, colourId: echo.id, size: "7x3.5" }, // colour + size changed
        { id: null, colourId: alab.id, size: "10x10", thickness: "20mm", finish: "Polish", quantity: 1, remarks: null }, // added
      ],
    });
    expect(res.changed).toBe(true);

    const req = await prisma.sampleRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(req).toMatchObject({ customerName: "Acme Kitchens Pvt Ltd", status: "PENDING", transportMode: "BY_HAND", handPersonName: "Suresh", remarks: "Call before sending" });
    const after = await items(r.id);
    expect(after.map((i) => [i.lineNo, i.colour.name, i.size.value, i.quantity, i.remarks])).toEqual([
      [1, "Echo White", "5×10", 6, "Rush"],
      [2, "Echo White", "7×3.5", 3, null],
      [3, "Alabaster", "10×10", 1, null],
    ]);
    // The unchanged line keeps its identity; a changed colour/spec is a new requirement with a fresh snapshot.
    expect(after[0].id).toBe(l1.id);
    expect(after[1].colourNameAtEntry).toBe("Echo White");
    // Stock is never moved by an edit.
    expect(await stockSnapshot()).toEqual(stockBefore);
    expect(await prisma.stockTransaction.count({ where: { type: "DEDUCTION" } })).toBe(0);
    const actions = (await prisma.auditLog.findMany({ where: { entityId: r.id }, orderBy: { createdAt: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["update", "edit-line", "remove-line", "add-lines"]));
  });

  it("reports no change when nothing was changed", async () => {
    const r = await newRequest([[echo.id, "5x10", 4]]);
    expect(await editRequest(r.id, await editInput(r.id))).toEqual({ changed: false });
  });

  it("is all or nothing: one bad line and nothing at all is saved", async () => {
    const r = await newRequest([
      [echo.id, "5x10", 4],
      [alab.id, "5x10", 2],
    ]);
    const base = await editInput(r.id);
    const attempt = editRequest(r.id, {
      ...base,
      customerName: "Changed",
      lines: [
        { ...base.lines[0], quantity: 9 },
        { ...base.lines[1], colourId: echo.id }, // now the same as line 1
      ],
    });
    await expect(attempt).rejects.toThrow(/Lines 1 and 2 have the same colour/);
    await expect(attempt).rejects.toBeInstanceOf(BusinessError);
    expect((await prisma.sampleRequest.findUniqueOrThrow({ where: { id: r.id } })).customerName).toBe("Acme Kitchens");
    expect((await items(r.id)).map((i) => i.quantity)).toEqual([4, 2]);
  });

  it("lines with issued pieces keep their colour and spec, can't go below issued and can't be removed", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest([
      [echo.id, "5x10", 5],
      [alab.id, "5x10", 2],
    ]);
    await dispatch(r.id, [{ requestItemId: r.items[0].id, quantity: 3 }]);
    const base = await editInput(r.id);
    const [issued, open] = base.lines;

    await expect(editRequest(r.id, { ...base, lines: [{ ...issued, colourId: ash.id }, open] })).rejects.toThrow(/can't change after pieces were issued/);
    await expect(editRequest(r.id, { ...base, lines: [{ ...issued, size: "8x12" }, open] })).rejects.toThrow(/can't change after pieces were issued/);
    await expect(editRequest(r.id, { ...base, lines: [{ ...issued, quantity: 2 }, open] })).rejects.toThrow(/less than the 3 already issued/);
    await expect(editRequest(r.id, { ...base, lines: [open] })).rejects.toThrow(/has issued pieces, so it can't be removed/);

    // Allowed: raise or lower to the issued quantity, edit the open line freely.
    await editRequest(r.id, { ...base, lines: [{ ...issued, quantity: 3 }, { ...open, colourId: ash.id, quantity: 4 }] });
    const after = await items(r.id);
    expect(after.map((i) => [i.colour.name, i.quantity, i.issuedQty])).toEqual([
      ["Echo White", 3, 3],
      ["Ash", 4, 0],
    ]);
    expect(await onHand(echo.id, "5x10")).toBe(7); // only the dispatch moved stock
  });

  it("refuses to save over lines that were added or removed elsewhere since the dialog opened", async () => {
    const r = await newRequest([[echo.id, "5x10", 4]]);
    const stale = await editInput(r.id);
    await prisma.requestItem.create({
      data: { requestId: r.id, lineNo: 2, colourId: alab.id, sizeId: r.items[0].sizeId, thicknessId: r.items[0].thicknessId, finishId: r.items[0].finishId, quantity: 1 },
    });
    await expect(editRequest(r.id, stale)).rejects.toThrow(/changed elsewhere/);
    expect(await prisma.requestItem.count({ where: { requestId: r.id } })).toBe(2);
  });

  it("keeps at least one line", async () => {
    const r = await newRequest([[echo.id, "5x10", 4]]);
    await expect(editRequest(r.id, { ...(await editInput(r.id)), lines: [] })).rejects.toThrow(/at least one colour line/);
  });
});

describe("removing a single line", () => {
  it("closes the numbering gap", async () => {
    const r = await newRequest([
      [echo.id, "5x10", 1],
      [alab.id, "5x10", 2],
      [ash.id, "5x10", 3],
    ]);
    await deleteRequestItem(r.items[1].id);
    expect((await items(r.id)).map((i) => [i.lineNo, i.colour.name])).toEqual([
      [1, "Echo White"],
      [2, "Ash"],
    ]);
  });
});

describe("deleting a request", () => {
  it("with nothing issued: removes the request and all its lines; stock untouched", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest([
      [echo.id, "5x10", 4],
      [alab.id, "5x10", 2],
    ]);
    const stockBefore = await stockSnapshot();
    expect(await deleteRequest(r.id)).toEqual({ requestNo: r.requestNo, pieces: 0, stock: null });
    expect(await prisma.sampleRequest.count()).toBe(0);
    expect(await prisma.requestItem.count()).toBe(0);
    expect(await stockSnapshot()).toEqual(stockBefore);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "delete" } });
    expect(log.changes).toMatchObject({ requestNo: r.requestNo, lines: 2 });
  });

  it("with issued pieces: refuses until the In-charge says what happens to that stock", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest([[echo.id, "5x10", 4]]);
    await dispatch(r.id, [{ requestItemId: r.items[0].id, quantity: 4 }]);
    await expect(deleteRequest(r.id)).rejects.toThrow(/4 pcs were already issued/);
    expect(await prisma.sampleRequest.count()).toBe(1);
    expect(await onHand(echo.id, "5x10")).toBe(6);
  });

  it("KEEP: samples were sent, so stock stays deducted; the ledger keeps its rows, unlinked and noted", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest([[echo.id, "5x10", 4]]);
    const d = await dispatch(r.id, [{ requestItemId: r.items[0].id, quantity: 4 }]);
    expect(await deleteRequest(r.id, "KEEP")).toMatchObject({ pieces: 4, stock: "KEEP" });

    expect(await onHand(echo.id, "5x10")).toBe(6);
    expect(await prisma.sampleRequest.count()).toBe(0);
    expect(await prisma.dispatch.count()).toBe(0);
    expect(await prisma.dispatchLine.count()).toBe(0);
    const ded = await prisma.stockTransaction.findFirstOrThrow({ where: { type: "DEDUCTION" } });
    expect(ded).toMatchObject({ quantity: 4, balanceAfter: 6, requestId: null, dispatchId: null });
    expect(ded.remarks).toContain(d.dispatchNo);
    expect(ded.remarks).toContain(`request ${r.requestNo} deleted`);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "delete" } });
    expect(log.changes).toMatchObject({ dispatches: d.dispatchNo, pieces: 4, stock: "kept as issued" });
  });

  it("RETURN: the dispatch was a mistake, so the pieces go back with a ledger entry and balances chain", async () => {
    await addStock("1001", "5x10", 10);
    await addStock("3001", "5x10", 5);
    const r = await newRequest([
      [echo.id, "5x10", 4],
      [alab.id, "5x10", 2],
    ]);
    await dispatch(r.id, [{ requestItemId: r.items[0].id, quantity: 3 }]);
    await dispatch(r.id, [
      { requestItemId: r.items[0].id, quantity: 1 },
      { requestItemId: r.items[1].id, quantity: 2 },
    ]);
    expect(await onHand(echo.id, "5x10")).toBe(6);
    expect(await onHand(alab.id, "5x10")).toBe(3);

    expect(await deleteRequest(r.id, "RETURN")).toMatchObject({ pieces: 6, stock: "RETURN" });
    expect(await onHand(echo.id, "5x10")).toBe(10);
    expect(await onHand(alab.id, "5x10")).toBe(5);
    const back = await prisma.stockTransaction.findMany({ where: { type: "ADJUSTMENT_IN" }, orderBy: { createdAt: "asc" } });
    expect(back.map((t) => t.quantity).sort()).toEqual([1, 2, 3]);
    expect(back.every((t) => t.remarks?.includes("recorded by mistake"))).toBe(true);
    // Every stock line's ledger still adds up to its balance.
    for (const s of await prisma.stockItem.findMany()) {
      const sum = await prisma.stockTransaction.aggregate({ where: { stockItemId: s.id }, _sum: { delta: true } });
      expect(sum._sum.delta).toBe(s.quantity);
    }
    expect(await prisma.stockTransaction.count({ where: { OR: [{ requestId: { not: null } }, { dispatchId: { not: null } }] } })).toBe(0);
  });
});

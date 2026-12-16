// Colour Master → Edit (now including the series) and permanent Delete.
// An edit changes the colour in place, so stock and requests follow it. A
// delete takes the colour's stock, ledger, request lines and dispatches with
// it in one transaction, leaves the other colours untouched, and stops if the
// numbers the In-charge confirmed changed in between.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { colourDeleteImpact, createColour, deleteColour, impactKey, listColours, updateColour, type ColourEdit } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry } from "@/lib/server/inventory";
import { BusinessError } from "@/lib/server/result";
import { createDispatch, createRequest, getRequestDetail } from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const T20 = spec(normaliseThickness("20mm"));
const POLISH = spec(normaliseFinish("Polish"));
const TODAY = "2026-12-16";

let echo: { id: string }, alab: { id: string }, ash: { id: string };

async function wipe() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
}

/** One stock entry with a row per [colour text, size, qty]. */
async function addStock(rows: [string, string, number][]) {
  return createStockEntry({
    kind: "RECEIPT",
    entryDate: TODAY,
    rows: rows.map(([colourText, size, qty], i) => ({ rowNumber: i + 1, colourText, size, thickness: "20mm", finish: "Polish", quantity: String(qty), remarks: "" })),
  });
}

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

const items = (requestId: string) => prisma.requestItem.findMany({ where: { requestId }, orderBy: { lineNo: "asc" } });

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

const edit = (id: string, e: ColourEdit) => prisma.$transaction((tx) => updateColour(tx, id, e));
const seriesNames = async () => (await prisma.series.findMany({ orderBy: { name: "asc" } })).map((s) => s.name);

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

describe("editing a colour's series and details", () => {
  it("moves a colour to another series; its stock and request lines follow, history keeps how it was recorded", async () => {
    await addStock([["1001", "5x10", 10]]);
    const r = await newRequest([[echo.id, "5x10", 2]]);
    const stockBefore = await prisma.stockItem.findMany({ where: { colourId: echo.id } });

    const res = await edit(echo.id, { seriesId: (await prisma.series.findUniqueOrThrow({ where: { nameKey: "nebula" } })).id, name: "Echo White", code: "1001", status: "ACTIVE" });

    expect(res.seriesName).toBe("Nebula");
    expect(res.seriesRemoved).toBe("Aurora"); // its only colour moved out
    expect(await seriesNames()).toEqual(["Nebula"]);
    // Same colour row: stock and request lines still point at it.
    expect(await prisma.stockItem.findMany({ where: { colourId: echo.id } })).toEqual(stockBefore);
    expect((await items(r.id))[0].colourId).toBe(echo.id);
    // Lists (Request Form dropdowns, Stock Balance) read the colour's series now.
    expect((await listColours()).find((c) => c.id === echo.id)?.seriesName).toBe("Nebula");
    const detail = await getRequestDetail(r.id);
    expect(detail!.items[0].seriesName).toBe("Nebula");
    expect(detail!.items[0].recordedAs).toBe("Echo White | Aurora | 1001");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Colour", entityId: echo.id, action: "update" } });
    expect(log.changes).toMatchObject({ before: { series: "Aurora" }, after: { series: "Nebula" }, seriesRemoved: "Aurora" });
  });

  it("a typed series name that differs only in case / spacing goes to the existing series", async () => {
    await edit(echo.id, { seriesName: "  nebula ", name: "Echo White", code: "1001", status: "ACTIVE" });
    expect(await seriesNames()).toEqual(["Nebula"]);
    expect((await prisma.colour.findUniqueOrThrow({ where: { id: echo.id }, include: { series: true } })).series.name).toBe("Nebula");
  });

  it("a typed new series name (e.g. a corrected spelling) adds that series; the old one stays while it still has colours", async () => {
    await edit(alab.id, { seriesName: "Nebulla Pro", name: "Alabaster", code: "3001", status: "DISCONTINUED", notes: "Moved" });
    expect(await seriesNames()).toEqual(["Aurora", "Nebula", "Nebulla Pro"]);
    const c = await prisma.colour.findUniqueOrThrow({ where: { id: alab.id }, include: { series: true } });
    expect(c).toMatchObject({ status: "DISCONTINUED", notes: "Moved", series: { name: "Nebulla Pro" } });
  });

  it("refuses a name already used in the target series and changes nothing", async () => {
    await createColour(prisma, { seriesName: "Aurora", code: "1002", name: "Ash" });
    const nebula = await prisma.series.findUniqueOrThrow({ where: { nameKey: "nebula" } });
    await expect(edit(ash.id, { seriesName: "Aurora", name: "Ash", code: "3004", status: "ACTIVE" })).rejects.toThrow(/already exists in Aurora/);
    expect((await prisma.colour.findUniqueOrThrow({ where: { id: ash.id } })).seriesId).toBe(nebula.id);
    // And a brand-new series typed for a refused save is not left behind.
    await createColour(prisma, { seriesName: "Zenith", code: "9001", name: "Ash" });
    await expect(edit(ash.id, { seriesName: "Zenith", name: "Ash", code: "3004", status: "ACTIVE" })).rejects.toThrow(BusinessError);
    await expect(edit(ash.id, { seriesName: "Brand New", name: "Ash", code: "1002", status: "ACTIVE" })).rejects.toThrow(/Code 1002/);
    expect(await seriesNames()).toEqual(["Aurora", "Nebula", "Zenith"]);
  });
});

describe("permanently deleting a colour", () => {
  it("shows what goes with it, then deletes exactly that and nothing of the other colours", async () => {
    const mixedEntry = await addStock([
      ["1001", "5x10", 10],
      ["3001", "5x10", 10],
    ]);
    await addStock([["1001", "7x3.5", 5]]); // holds only Echo White → removed with it
    const a = await newRequest([
      [echo.id, "5x10", 4],
      [alab.id, "5x10", 2],
    ]);
    const b = await newRequest([[echo.id, "8x12", 1]]); // only Echo White → removed entirely
    const c = await newRequest([[ash.id, "5x10", 1]]); // untouched
    const mixedDispatch = await dispatch(a.id, [
      { requestItemId: a.items[0].id, quantity: 1 },
      { requestItemId: a.items[1].id, quantity: 1 },
    ]);
    const echoOnlyDispatch = await dispatch(a.id, [{ requestItemId: a.items[0].id, quantity: 2 }]);

    const impact = await colourDeleteImpact(echo.id);
    expect(impact).toMatchObject({
      colour: { name: "Echo White", code: "1001", seriesName: "Aurora" },
      stock: { combinations: 2, pieces: 7 + 5, ledgerRows: 4, entriesRemoved: 1 },
      requests: { lines: 2, requests: 2, removed: 1, removedNos: [b.requestNo], issuedPieces: 3, dispatchLines: 2, dispatchesRemoved: 1 },
      seriesRemoved: true,
    });

    const res = await deleteColour(echo.id, impactKey(impact));
    expect(res.seriesRemoved).toBe("Aurora");

    // Colour Master, dropdowns, series.
    expect(await prisma.colour.findUnique({ where: { id: echo.id } })).toBeNull();
    expect((await listColours()).map((x) => x.name)).toEqual(["Alabaster", "Ash"]);
    expect(await seriesNames()).toEqual(["Nebula"]);
    // Inventory: Echo White's stock lines and ledger are gone; Alabaster's stay exactly as they were.
    expect(await prisma.stockItem.count({ where: { colourId: echo.id } })).toBe(0);
    const alabStock = await prisma.stockItem.findFirstOrThrow({ where: { colourId: alab.id } });
    expect(alabStock.quantity).toBe(9);
    const alabLedger = await prisma.stockTransaction.findMany({ where: { stockItemId: alabStock.id }, orderBy: { createdAt: "asc" } });
    expect(alabLedger.map((t) => [t.type, t.balanceAfter])).toEqual([
      ["ADDITION", 10],
      ["DEDUCTION", 9],
    ]);
    expect(alabLedger[1].dispatchId).toBe(mixedDispatch.id);
    expect(await prisma.stockTransaction.count()).toBe(2);
    expect((await prisma.stockEntry.findMany()).map((e) => e.id)).toEqual([mixedEntry.id]);
    // Requests: A keeps its Alabaster line, renumbered 1; B (only Echo White) is gone; C untouched.
    const aLines = await items(a.id);
    expect(aLines.map((l) => [l.lineNo, l.colourId, l.issuedQty])).toEqual([[1, alab.id, 1]]);
    expect(await prisma.sampleRequest.findUnique({ where: { id: b.id } })).toBeNull();
    expect((await items(c.id)).map((l) => l.colourId)).toEqual([ash.id]);
    // Dispatches: the mixed one keeps its Alabaster line; the Echo-only one is gone.
    expect((await prisma.dispatchLine.findMany({ where: { dispatchId: mixedDispatch.id } })).map((l) => l.requestItemId)).toEqual([a.items[1].id]);
    expect(await prisma.dispatch.findUnique({ where: { id: echoOnlyDispatch.id } })).toBeNull();
    // History: on the request that lost a line, the removed request, and the colour.
    const aLog = await prisma.auditLog.findFirstOrThrow({ where: { entity: "SampleRequest", entityId: a.id, action: "remove-line" } });
    expect(aLog.changes).toMatchObject({ line: 1, colour: "Echo White · 5×10 · 20mm · Polish", quantity: 4, issued: 3, reason: expect.stringContaining("deleted from the Colour Master") });
    expect(await prisma.auditLog.count({ where: { entity: "SampleRequest", entityId: b.id, action: "delete" } })).toBe(1);
    const cLog = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Colour", entityId: echo.id, action: "delete" } });
    expect(cLog.changes).toMatchObject({ name: "Echo White", requestLines: 2, requestsRemoved: [b.requestNo], seriesRemoved: "Aurora" });
    // The pages that read the rest still work.
    expect(await getRequestDetail(a.id)).not.toBeNull();
  });

  it("an unused colour goes alone; its series stays while other colours are in it", async () => {
    const impact = await colourDeleteImpact(ash.id);
    expect(impact.stock.combinations + impact.requests.lines).toBe(0);
    expect(impact.seriesRemoved).toBe(false);
    await deleteColour(ash.id, impactKey(impact));
    expect(await prisma.colour.count()).toBe(2);
    expect(await seriesNames()).toEqual(["Aurora", "Nebula"]);
  });

  it("deletes nothing when the colour's stock or requests changed after the numbers were shown", async () => {
    await addStock([["1001", "5x10", 10]]);
    const shown = impactKey(await colourDeleteImpact(echo.id));
    await addStock([["1001", "5x10", 3]]); // someone receives stock meanwhile
    await expect(deleteColour(echo.id, shown)).rejects.toThrow(/changed since you opened this/);
    await newRequest([[echo.id, "5x10", 1]]);
    await expect(deleteColour(echo.id, shown)).rejects.toThrow(BusinessError);
    expect(await prisma.colour.findUnique({ where: { id: echo.id } })).not.toBeNull();
    expect((await prisma.stockItem.findFirstOrThrow({ where: { colourId: echo.id } })).quantity).toBe(13);
    // With the latest numbers it goes through.
    await deleteColour(echo.id, impactKey(await colourDeleteImpact(echo.id)));
    expect(await prisma.colour.findUnique({ where: { id: echo.id } })).toBeNull();
  });

  it("refuses a colour that no longer exists", async () => {
    const key = impactKey(await colourDeleteImpact(ash.id));
    await deleteColour(ash.id, key);
    await expect(deleteColour(ash.id, key)).rejects.toThrow(/no longer exists/);
    await expect(colourDeleteImpact(ash.id)).rejects.toThrow(/no longer exists/);
  });
});

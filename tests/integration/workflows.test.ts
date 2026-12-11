// End-to-end business workflows against a real PostgreSQL test database:
// stock additions, request creation (form + Excel upload), live availability,
// dispatch deductions and every guard against wrong stock movements.
import ExcelJS from "exceljs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as downloadRequestForm } from "@/app/api/templates/request/route";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { FORM } from "@/lib/excel/request-layout";
import { applyMasterImport, createColour, planMasterImport, updateColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry } from "@/lib/server/inventory";
import { createDispatch, createRequest, deleteRequest, getRequestDetail, listRequests, patchRequest, updateRequestItem, type DispatchInput } from "@/lib/server/requests";
import { requestsVersion } from "@/lib/server/stock-version";
import { ensureStandardSpecs } from "@/lib/server/specs";
import { confirmUpload, previewUpload } from "@/lib/server/uploads";
import { fillRequestForm, flatRequestSheet, xlsxFile, type FilledLine } from "../helpers/request-form";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const S5x10 = spec(normaliseSize("5x10"));
const S8x12 = spec(normaliseSize("8x12"));
const T20 = spec(normaliseThickness("20mm"));
const POLISH = spec(normaliseFinish("Polish"));
const TODAY = "2026-12-03";

let echo: { id: string }, alab: { id: string };

async function wipe() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
}

async function addStock(colourText: string, size: string, qty: number, kind: "RECEIPT" | "OPENING" = "RECEIPT") {
  return createStockEntry({
    kind,
    entryDate: TODAY,
    rows: [{ rowNumber: 1, colourText, size, thickness: "20mm", finish: "Polish", quantity: String(qty), remarks: "" }],
  });
}

async function onHand(colourId: string, size = S5x10) {
  const item = await prisma.stockItem.findFirst({ where: { colourId, size: { valueKey: size.key } } });
  return item?.quantity ?? 0;
}

function dispatchInput(requestId: string, lines: { requestItemId: string; quantity: number }[], key = crypto.randomUUID()): DispatchInput {
  return {
    requestId,
    idempotencyKey: key,
    dispatchDate: TODAY,
    transportMode: "COURIER",
    trackingNumber: "BLU123",
    handPersonName: null,
    transportOther: null,
    remarks: null,
    lines,
    markDispatched: true,
  };
}

async function newRequest(qty: number, colourId = echo.id) {
  const r = await createRequest({
    requestDate: TODAY,
    customerName: `Acme ${crypto.randomUUID().slice(0, 6)}`,
    salesperson: "Ravi",
    source: "FORM",
    lines: [{ colourId, size: S5x10, thickness: T20, finish: POLISH, quantity: qty }],
  });
  const items = await prisma.requestItem.findMany({ where: { requestId: r.id } });
  return { ...r, itemId: items[0].id };
}

beforeAll(async () => {
  await prisma.$connect();
});

beforeEach(async () => {
  await wipe();
  await ensureStandardSpecs();
  echo = await createColour(prisma, { seriesName: "Aurora", code: "1001", name: "Echo White" });
  alab = await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
});

describe("stock additions", () => {
  it("adds stock, creates the combination once and writes the ledger", async () => {
    await addStock("1001", "5x10", 10);
    await addStock("Echo White | Aurora | 1001", "5 X 10", 5); // same combination, other spelling
    expect(await onHand(echo.id)).toBe(15);
    expect(await prisma.stockItem.count()).toBe(1);
    const txns = await prisma.stockTransaction.findMany({ orderBy: { createdAt: "asc" } });
    expect(txns.map((t) => [t.type, t.balanceBefore, t.balanceAfter])).toEqual([
      ["ADDITION", 0, 10],
      ["ADDITION", 10, 15],
    ]);
  });

  it("rejects the whole entry if any line is invalid", async () => {
    await expect(
      createStockEntry({
        kind: "RECEIPT",
        entryDate: TODAY,
        rows: [
          { rowNumber: 1, colourText: "1001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "4", remarks: "" },
          { rowNumber: 2, colourText: "Unknown colour", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "4", remarks: "" },
        ],
      }),
    ).rejects.toThrow(/need correction/);
    expect(await prisma.stockTransaction.count()).toBe(0);
  });

  it("an adjustment-out can never take stock below zero", async () => {
    await addStock("1001", "5x10", 3);
    await expect(
      createStockEntry({
        kind: "ADJUSTMENT",
        entryDate: TODAY,
        remarks: "breakage",
        rows: [{ rowNumber: 1, colourText: "1001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "5", direction: "OUT", remarks: "" }],
      }),
    ).rejects.toThrow();
    expect(await onHand(echo.id)).toBe(3);
  });

  it("the database itself refuses a negative balance, even bypassing the app", async () => {
    await addStock("1001", "5x10", 2);
    await expect(prisma.$executeRawUnsafe(`UPDATE stock_items SET quantity = -1`)).rejects.toThrow();
  });
});

describe("availability", () => {
  it("is computed live per line: available, partial, unavailable", async () => {
    await addStock("1001", "5x10", 4);
    const r = await createRequest({
      requestDate: TODAY,
      customerName: "Acme",
      salesperson: "Ravi",
      source: "FORM",
      lines: [
        { colourId: echo.id, size: S5x10, thickness: T20, finish: POLISH, quantity: 3 },
        { colourId: echo.id, size: S8x12, thickness: T20, finish: POLISH, quantity: 2 }, // no stock of this size
        { colourId: alab.id, size: S5x10, thickness: T20, finish: POLISH, quantity: 1 },
      ],
    });
    let d = (await getRequestDetail(r.id))!;
    expect(d.items.map((i) => i.availability.state)).toEqual(["AVAILABLE", "UNAVAILABLE", "UNAVAILABLE"]);

    await addStock("3001", "5x10", 1);
    await createStockEntry({
      kind: "ADJUSTMENT",
      entryDate: TODAY,
      remarks: "count correction",
      rows: [{ rowNumber: 1, colourText: "1001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "2", direction: "OUT", remarks: "" }],
    });
    d = (await getRequestDetail(r.id))!;
    expect(d.items.map((i) => [i.availability.state, i.availability.available, i.availability.shortage])).toEqual([
      ["PARTIAL", 2, 1],
      ["UNAVAILABLE", 0, 2],
      ["AVAILABLE", 1, 0],
    ]);
    // Creating a request never touches stock.
    expect(await onHand(echo.id)).toBe(2);
  });
});

describe("dispatch (the only thing that deducts stock)", () => {
  it("deducts exactly the issued quantity and marks the request Dispatched", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest(4);
    const res = await createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 4 }]));
    expect(res).toMatchObject({ duplicate: false, statusChanged: true });
    expect(await onHand(echo.id)).toBe(6);
    const req = await prisma.sampleRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(req).toMatchObject({ status: "DISPATCHED", transportMode: "COURIER", trackingNumber: "BLU123" });
    const ded = await prisma.stockTransaction.findFirstOrThrow({ where: { type: "DEDUCTION" } });
    expect(ded).toMatchObject({ quantity: 4, delta: -4, balanceBefore: 10, balanceAfter: 6, requestId: r.id });
    // The history records the status transition itself, with a timestamp.
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "dispatch" } });
    expect(log.changes).toMatchObject({ pieces: 4, status: [null, "DISPATCHED"] }); // from not set
    expect(log.createdAt).toBeInstanceOf(Date);
  });

  it("partial dispatch keeps the request open; the rest can follow later", async () => {
    await addStock("1001", "5x10", 3);
    const r = await newRequest(5);
    const first = await createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 3 }]));
    expect(first.statusChanged).toBe(false);
    // Still open: a partial dispatch leaves the Live Status as it was (not set).
    expect((await prisma.sampleRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBeNull();
    await addStock("1001", "5x10", 2);
    await createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 2 }]));
    expect(await onHand(echo.id)).toBe(0);
    expect((await prisma.requestItem.findUniqueOrThrow({ where: { id: r.itemId } })).issuedQty).toBe(5);
  });

  it("refuses to issue more than is in stock — nothing changes", async () => {
    await addStock("1001", "5x10", 2);
    const r = await newRequest(5);
    await expect(createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 3 }]))).rejects.toThrow();
    expect(await onHand(echo.id)).toBe(2);
    expect((await prisma.requestItem.findUniqueOrThrow({ where: { id: r.itemId } })).issuedQty).toBe(0);
    expect(await prisma.dispatch.count()).toBe(0);
  });

  it("refuses to issue more than was requested", async () => {
    await addStock("1001", "5x10", 20);
    const r = await newRequest(5);
    await expect(createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 6 }]))).rejects.toThrow(/still to issue/);
    await createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 5 }]));
    await expect(createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 1 }]))).rejects.toThrow(/still to issue/);
    expect(await onHand(echo.id)).toBe(15);
  });

  it("refuses when there is no stock of that combination at all", async () => {
    const r = await newRequest(1, alab.id);
    await expect(createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 1 }]))).rejects.toThrow(/no stock/);
  });

  it("a repeated submit (same idempotency key) deducts only once", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest(4);
    const input = dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 2 }], "fixed-key-1");
    const a = await createDispatch(input);
    const b = await createDispatch(input);
    expect(b).toMatchObject({ id: a.id, duplicate: true });
    expect(await onHand(echo.id)).toBe(8);
    expect(await prisma.stockTransaction.count({ where: { type: "DEDUCTION" } })).toBe(1);
  });

  it("parallel double-click with the same key deducts only once", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest(4);
    const input = dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 4 }], "race-key");
    const results = await Promise.allSettled([createDispatch(input), createDispatch(input), createDispatch(input)]);
    expect(results.every((x) => x.status === "fulfilled")).toBe(true);
    expect(await onHand(echo.id)).toBe(6);
    expect(await prisma.dispatch.count()).toBe(1);
  });

  it("two requests racing for the last pieces: stock never goes negative", async () => {
    await addStock("1001", "5x10", 5);
    const a = await newRequest(4);
    const b = await newRequest(4);
    const results = await Promise.allSettled([
      createDispatch(dispatchInput(a.id, [{ requestItemId: a.itemId, quantity: 4 }])),
      createDispatch(dispatchInput(b.id, [{ requestItemId: b.itemId, quantity: 4 }])),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await onHand(echo.id)).toBe(1);
    const txns = await prisma.stockTransaction.findMany({ where: { type: "DEDUCTION" } });
    expect(txns).toHaveLength(1);
    const issued = await prisma.requestItem.aggregate({ _sum: { issuedQty: true } });
    expect(issued._sum.issuedQty).toBe(4);
  });

  it("two different dispatches of the same line at once: never more than requested, deducted once", async () => {
    await addStock("1001", "5x10", 10);
    const r = await newRequest(4);
    const results = await Promise.allSettled([
      createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 3 }])),
      createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 3 }])),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(String((results.find((x) => x.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/still to issue/);
    expect((await prisma.requestItem.findUniqueOrThrow({ where: { id: r.itemId } })).issuedQty).toBe(3);
    expect(await onHand(echo.id)).toBe(7);
    expect(await prisma.stockTransaction.count({ where: { type: "DEDUCTION" } })).toBe(1);
  });

  it("a line edit racing a dispatch never leaves issued pieces on a different specification", async () => {
    await addStock("1001", "5x10", 50);
    await addStock("1001", "8x12", 50);
    for (let round = 0; round < 6; round++) {
      const r = await newRequest(4);
      const edit = () => updateRequestItem(r.itemId, { colourId: echo.id, size: "8x12", thickness: "20mm", finish: "Polish", quantity: 4, remarks: null });
      const dispatch = () => createDispatch(dispatchInput(r.id, [{ requestItemId: r.itemId, quantity: 2 }]));
      // Alternate who starts first; either may win, but the result must always be consistent.
      await Promise.allSettled(round % 2 ? [edit(), dispatch()] : [dispatch(), edit()]);
      const item = await prisma.requestItem.findUniqueOrThrow({ where: { id: r.itemId } });
      const lines = await prisma.dispatchLine.findMany({ where: { requestItemId: r.itemId }, include: { stockItem: true } });
      expect(lines.reduce((s, l) => s + l.quantity, 0)).toBe(item.issuedQty);
      for (const l of lines) expect([l.stockItem.colourId, l.stockItem.sizeId, l.stockItem.thicknessId, l.stockItem.finishId]).toEqual([item.colourId, item.sizeId, item.thicknessId, item.finishId]);
    }
    // Every piece that left stock is accounted for by an issued line, and the ledger balances.
    const issued = (await prisma.requestItem.aggregate({ _sum: { issuedQty: true } }))._sum.issuedQty ?? 0;
    expect((await onHand(echo.id, S5x10)) + (await onHand(echo.id, S8x12))).toBe(100 - issued);
    const deducted = (await prisma.stockTransaction.aggregate({ where: { type: "DEDUCTION" }, _sum: { quantity: true } }))._sum.quantity ?? 0;
    expect(deducted).toBe(issued);
  });
});

// ───────────────────────────── Excel upload ─────────────────────────────

/** A plain table with the details on every row: several requests in one sheet (header in row 1, data from row 2). */
async function filledTemplate(rows: (string | number | null)[][]): Promise<File> {
  return xlsxFile(await flatRequestSheet(rows));
}

describe("Request Form (Excel): download → salesperson fills it → email → upload → import", () => {
  it("imports all 25 lines of a filled form as one request, exactly as entered", async () => {
    // 1. The In-charge downloads the form: the same route the Download Request Form (Excel) button calls.
    const res = await downloadRequestForm();
    expect(res.headers.get("content-type")).toMatch(/spreadsheetml/);
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="Sampling-Request-Form-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const template = Buffer.from(await res.arrayBuffer());

    // 2. The salesperson picks every value from the form's own dropdown lists.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(template as unknown as ArrayBuffer);
    const hidden = wb.getWorksheet("Lists")!;
    const column = (col: number) => {
      const out: string[] = [];
      for (let r = 2; hidden.getCell(r, col).value != null; r++) out.push(String(hidden.getCell(r, col).value));
      return out;
    };
    // Lists: A sizes · B thicknesses · C finishes · L the Colour Name dropdown (A to Z) · M the Series each entry fills in.
    const [sizes, thicknesses, finishes, colourNames, theirSeries] = [column(1), column(2), column(3), column(12), column(13)];
    expect(colourNames).toEqual(["Alabaster", "Echo White"]);
    expect(theirSeries).toEqual(["Nebula", "Aurora"]);
    const combos: FilledLine[] = [];
    for (const f of finishes) for (const t of thicknesses) for (const sz of sizes) colourNames.forEach((c, ci) => combos.push([theirSeries[ci], c, sz, t, f, 0]));
    const lines = combos.slice(0, 25).map((l, i): FilledLine => [l[0], l[1], l[2], l[3], l[4], i + 1, i % 5 === 0 ? `line ${i + 1} note` : null]);
    const filled = await fillRequestForm(template, {
      requestDate: new Date(Date.UTC(2026, 11, 5)),
      customerName: "Acme Kitchens",
      salesperson: "Ravi Kumar",
      remarks: "Deliver to the site office",
      lines,
    }, { seriesFromFormula: true }); // only the Colour Name is picked: Excel fills the Series in

    // 3. Email: the attachment arrives byte for byte, under the salesperson's file name.
    const received = xlsxFile(Buffer.from(filled), "Request - Acme Kitchens - 05-12-2026.xlsx");

    // 4. The In-charge uploads it: preview first, then import.
    const preview = await previewUpload(received);
    expect(preview).toMatchObject({ sheetName: "Request Form", blankRowsSkipped: 0, extraColumns: [] });
    expect(preview.rows).toHaveLength(25);
    const done = await confirmUpload(received, { expectedHash: preview.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] });
    expect(done).toMatchObject({ lines: 25 });
    expect(done.requestNos).toHaveLength(1);

    // 5. Every record is in the ERP as entered.
    const req = await prisma.sampleRequest.findFirstOrThrow({
      include: { items: { orderBy: { lineNo: "asc" }, include: { size: true, thickness: true, finish: true } } },
    });
    expect(req).toMatchObject({ requestNo: done.requestNos[0], customerName: "Acme Kitchens", salesperson: "Ravi Kumar", remarks: "Deliver to the site office", source: "UPLOAD", status: null });
    expect(req.requestDate.toISOString().slice(0, 10)).toBe("2026-12-05");
    const ids = { "Echo White": echo.id, Alabaster: alab.id } as Record<string, string>;
    expect(
      req.items.map((it) => [it.lineNo, it.colourId, it.size.value, it.thickness.value, it.finish.value, it.quantity, it.remarks, it.sourceRow]),
    ).toEqual(lines.map((l, i) => [i + 1, ids[l[1]!], l[2], l[3], l[4], i + 1, l[6] ?? null, FORM.firstLine + i]));
    expect(await prisma.requestUpload.findFirstOrThrow()).toMatchObject({ fileName: "Request - Acme Kitchens - 05-12-2026.xlsx", totalRows: 25, importedRows: 25, requestCount: 1 });
    expect(await prisma.stockTransaction.count()).toBe(0); // a request never moves stock
  });
});

describe("Excel upload", () => {
  const goodRows = [
    ["03-12-2026", "Acme Kitchens", "Ravi", "Echo White | Aurora | 1001", "5×10", "20mm", "Polish", 2, null],
    ["03-12-2026", "Acme Kitchens", "Ravi", "3001", "8x12", "20mm", "Leather", 1, null],
    ["03-12-2026", "Stone Co", "Meera", "Alabaster", "5×10", "20mm", "Polish", 3, null],
  ];

  it("imports one parent request per customer with a child line per colour/spec", async () => {
    const file = await filledTemplate(goodRows);
    const preview = await previewUpload(file);
    expect(preview.rows).toHaveLength(3);
    const res = await confirmUpload(file, { expectedHash: preview.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] });
    expect(res.requestNos).toHaveLength(2);
    expect(res.lines).toBe(3);
    const reqs = await prisma.sampleRequest.findMany({ include: { items: true }, orderBy: { requestNo: "asc" } });
    expect(reqs.map((r) => [r.customerName, r.items.length, r.source])).toEqual([
      ["Acme Kitchens", 2, "UPLOAD"],
      ["Stone Co", 1, "UPLOAD"],
    ]);
    const upload = await prisma.requestUpload.findFirstOrThrow();
    expect(upload).toMatchObject({ totalRows: 3, importedRows: 3, requestCount: 2, status: "IMPORTED" });
    // The In-charge's own columns stay empty: the upload fills only what the sheet holds.
    for (const r of reqs) {
      expect(r).toMatchObject({ status: null, statusOther: null, transportMode: null, trackingNumber: null, handPersonName: null, transportOther: null, remarks: null });
      expect(r.items.every((i) => i.issuedQty === 0)).toBe(true);
    }
    // Uploading requests never touches stock.
    expect(await prisma.stockTransaction.count()).toBe(0);
  });

  it("blocks importing the same file twice", async () => {
    const file = await filledTemplate(goodRows);
    const p = await previewUpload(file);
    await confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] });
    const again = await previewUpload(file);
    expect(again.alreadyImported).not.toBeNull();
    await expect(confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] })).rejects.toThrow(/already imported/);
    expect(await prisma.sampleRequest.count()).toBe(2);
  });

  it("two confirms of the same file at the same moment import it once", async () => {
    const file = await filledTemplate(goodRows);
    const p = await previewUpload(file);
    const payload = { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] };
    const results = await Promise.allSettled([confirmUpload(file, payload), confirmUpload(file, payload), confirmUpload(file, payload)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of results.filter((r) => r.status === "rejected")) expect(String((x as PromiseRejectedResult).reason)).toMatch(/already imported/);
    expect(await prisma.requestUpload.count()).toBe(1);
    expect(await prisma.sampleRequest.count()).toBe(2);
  });

  it("refuses invalid rows until corrected or excluded — never silently skipped", async () => {
    const file = await filledTemplate([...goodRows, ["03-12-2026", "Stone Co", "Meera", "Nonexistent", "5×10", "20mm", "Polish", 2, null]]);
    const p = await previewUpload(file);
    const base = { expectedHash: p.fileHash, excluded: [] as number[], acknowledgedDuplicates: [] as string[] };
    await expect(confirmUpload(file, { ...base, corrections: {} })).rejects.toThrow(/row 5/);
    expect(await prisma.sampleRequest.count()).toBe(0);

    // Correct the colour by picking it, as the preview grid does.
    const res = await confirmUpload(file, { ...base, corrections: { "5": { colourId: echo.id } } });
    expect(res.lines).toBe(4);
    const upload = await prisma.requestUpload.findFirstOrThrow();
    expect(upload.correctedRows).toBe(1);
  });

  it("excluded rows are recorded, not imported", async () => {
    const file = await filledTemplate([...goodRows, [null, null, null, "garbage", null, null, null, null, null]]);
    const p = await previewUpload(file);
    const res = await confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [5], acknowledgedDuplicates: [] });
    expect(res.lines).toBe(3);
    const upload = await prisma.requestUpload.findFirstOrThrow();
    expect(upload).toMatchObject({ totalRows: 4, excludedRows: 1, importedRows: 3 });
  });

  it("warns about a request already in the ERP and needs it acknowledged", async () => {
    await createRequest({
      requestDate: TODAY,
      customerName: "Stone Co",
      salesperson: "Meera",
      source: "FORM",
      lines: [{ colourId: alab.id, size: S5x10, thickness: T20, finish: POLISH, quantity: 3 }],
    });
    const file = await filledTemplate(goodRows);
    const p = await previewUpload(file);
    const keys = Object.keys(p.duplicates);
    expect(keys).toHaveLength(1);
    await expect(confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] })).rejects.toThrow(/already in the ERP/);
    await confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: keys });
    expect(await prisma.sampleRequest.count()).toBe(3);
  });

  it("refuses if the file changed between preview and import", async () => {
    const file = await filledTemplate(goodRows);
    await expect(confirmUpload(file, { expectedHash: "0".repeat(64), corrections: {}, excluded: [], acknowledgedDuplicates: [] })).rejects.toThrow(/changed/);
  });
});

describe("request list", () => {
  it("lists latest first and filters by availability", async () => {
    await addStock("1001", "5x10", 2);
    const a = await newRequest(1);
    const b = await newRequest(5);
    const all = await listRequests({});
    expect(all.rows.map((r) => r.id)).toEqual([b.id, a.id]);
    const short = await listRequests({ availability: "SHORT" });
    expect(short.rows.map((r) => r.id)).toEqual([b.id]);
  });

  it("puts the request received last at the top (S.No 1), whatever its Request Date or source, keeping every Request ID", async () => {
    // A manual entry dated today, then an uploaded Excel request dated last month, then a manual entry dated two months back.
    const manual = await newRequest(1);
    const file = await filledTemplate([["01-11-2026", "Old Co", "Meera", "3001", "5×10", "20mm", "Polish", 2, null]]);
    const p = await previewUpload(file);
    const uploaded = await confirmUpload(file, { expectedHash: p.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: [] });
    const late = await createRequest({
      requestDate: "2026-10-01",
      customerName: "Told on WhatsApp",
      salesperson: "Ravi",
      source: "FORM",
      lines: [{ colourId: echo.id, size: S5x10, thickness: T20, finish: POLISH, quantity: 3 }],
    });

    const list = await listRequests({});
    // S.No on the page is the row's position (page 1 starts at 1), so this order is the S.No order.
    expect(list.rows.map((r) => [r.requestNo, r.source])).toEqual([
      [late.requestNo, "FORM"],
      [uploaded.requestNos[0], "UPLOAD"],
      [manual.requestNo, "FORM"],
    ]);
    // Request IDs were given in the order received and never change.
    expect([manual.requestNo, uploaded.requestNos[0], late.requestNo]).toEqual(["SR-2026-00001", "SR-2026-00002", "SR-2026-00003"]);
    // Uploaded and manual requests are the same kind of record: lines, availability and the In-charge's columns.
    for (const r of list.rows) {
      expect(r.items).toHaveLength(1);
      expect(r.items[0].availability.requested).toBeGreaterThan(0);
      expect(r).toMatchObject({ status: null, transportMode: null, remarks: null });
    }
  });

  it("the list's version moves when a request is added, edited or deleted, so an open All Requests refreshes itself", async () => {
    const v0 = await requestsVersion();
    const r = await newRequest(1);
    const v1 = await requestsVersion();
    expect(v1).not.toBe(v0);
    await patchRequest(r.id, { status: "PENDING" });
    const v2 = await requestsVersion();
    expect(v2).not.toBe(v1);
    await deleteRequest(r.id);
    expect(await requestsVersion()).not.toBe(v2);
  });

  it("filters by Live Status, including requests whose status isn't set yet", async () => {
    const a = await newRequest(1);
    const b = await newRequest(2);
    await prisma.sampleRequest.update({ where: { id: b.id }, data: { status: "COMPLETED" } });
    expect((await listRequests({ status: "NONE" })).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await listRequests({ status: "COMPLETED" })).rows.map((r) => r.id)).toEqual([b.id]);
    // Sorting by status puts not-set first going up, last going down.
    expect((await listRequests({ sort: "status", dir: "asc" })).rows.map((r) => r.id)).toEqual([a.id, b.id]);
    expect((await listRequests({ sort: "status", dir: "desc" })).rows.map((r) => r.id)).toEqual([b.id, a.id]);
  });
});

describe("Colour Master S.NO.", () => {
  const serials = async () => (await prisma.colour.findMany({ orderBy: { serialNo: "asc" }, select: { name: true, serialNo: true } })).map((c) => [c.serialNo, c.name]);

  it("numbers colours 1, 2, 3… as they are added, by hand or by a master import, and an edit keeps the number", async () => {
    await createColour(prisma, { seriesName: "Aurora", code: "1002", name: "Snow" });
    const rows = [
      { series: "Kosmic", code: "5001", name: "Basalt", status: null, sheet: "Kosmic", row: 2, warnings: [] },
      { series: "Kosmic", code: "5002", name: "Slate", status: null, sheet: "Kosmic", row: 3, warnings: [] },
    ];
    const plan = await planMasterImport(rows);
    await applyMasterImport(rows, new Set(plan.map((p) => p.id)));
    await updateColour(prisma, alab.id, { name: "Alabaster Matt", code: "3001", status: "DISCONTINUED" });
    expect(await serials()).toEqual([
      [1, "Echo White"],
      [2, "Alabaster Matt"],
      [3, "Snow"],
      [4, "Basalt"],
      [5, "Slate"],
    ]);
  });
});

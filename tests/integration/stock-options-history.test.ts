// Stock options (exact spec + every other stocked spec of the same colour),
// request-time snapshots and Request History search, against real PostgreSQL.
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { analyseStock } from "@/lib/domain/stock-options";
import { buildRequestTemplate, REQUEST_SHEET_NAME } from "@/lib/excel/request-template";
import { createColour, updateColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { searchHistory, historyParams } from "@/lib/server/history";
import { createStockEntry } from "@/lib/server/inventory";
import { createDispatch, createRequest, getRequestDetail, updateRequestItem } from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";
import { colourStockLines } from "@/lib/server/stock-options";
import { previewUpload } from "@/lib/server/uploads";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const S5x10 = spec(normaliseSize("5x10"));
const T20 = spec(normaliseThickness("20mm"));
const POLISH = spec(normaliseFinish("Polish"));

let bw: { id: string }, other: { id: string };

async function stock(colourText: string, size: string, thickness: string, finish: string, qty: number) {
  await createStockEntry({
    kind: "RECEIPT",
    entryDate: "2026-12-01",
    rows: [{ rowNumber: 1, colourText, size, thickness, finish, quantity: String(qty), remarks: "" }],
  });
}

async function request(customerName: string, salesperson: string, requestDate: string, qty = 15, colourId = bw.id) {
  return createRequest({
    requestDate,
    customerName,
    salesperson,
    source: "FORM",
    lines: [{ colourId, size: S5x10, thickness: T20, finish: POLISH, quantity: qty }],
  });
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
  await ensureStandardSpecs();
  bw = await createColour(prisma, { seriesName: "Aurora", code: "1003", name: "Brilliant White" });
  other = await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
  // The example from the requirement, plus a custom spec and another colour.
  await stock("1003", "5x10", "20mm", "Polish", 10);
  await stock("1003", "5x10", "8mm", "Polish", 13);
  await stock("1003", "10x10", "20mm", "Polish", 20);
  await stock("1003", "8x12", "20mm", "Polish", 8);
  await stock("1003", "7x3.5", "8mm", "Polish", 12);
  await stock("1003", "24x12", "15mm", "Matt", 3);
  await stock("3001", "5x10", "20mm", "Polish", 50);
});

describe("stock options from live database balances", () => {
  it("lists every positive-stock spec of the colour, custom ones included, never another colour", async () => {
    const lines = await colourStockLines([bw.id]);
    expect(lines).toHaveLength(6);
    expect(lines.every((l) => l.colourId === bw.id && l.quantity > 0)).toBe(true);
    expect(lines.map((l) => `${l.size.value} ${l.thickness.value} ${l.finish.value}`)).toContain("24×12 15mm Matt");

    const a = analyseStock({ colourId: bw.id, size: S5x10, thickness: T20, finish: POLISH, quantity: 15 }, lines);
    expect(a).toMatchObject({ state: "PARTIAL", available: 10, shortage: 5 });
    expect(a.alternatives.map((o) => o.quantity)).toEqual([20, 13, 8, 12, 3]);
  });

  it("a combination that is sold out drops out of the list", async () => {
    const r = await request("Acme", "Ravi", "2026-12-02", 10);
    const item = await prisma.requestItem.findFirstOrThrow({ where: { requestId: r.id } });
    await createDispatch({
      requestId: r.id,
      idempotencyKey: "k1",
      dispatchDate: "2026-12-03",
      transportMode: null,
      trackingNumber: null,
      handPersonName: null,
      transportOther: null,
      remarks: null,
      lines: [{ requestItemId: item.id, quantity: 10 }],
      markDispatched: true,
    });
    const lines = await colourStockLines([bw.id]);
    expect(lines.find((l) => l.size.key === "5x10" && l.thickness.key === "20")).toBeUndefined();
  });

  it("shows pieces already promised to other open requests, but not the request's own", async () => {
    const a = await request("Acme", "Ravi", "2026-12-02", 6);
    await request("Stone Co", "Meera", "2026-12-02", 4);
    const all = await colourStockLines([bw.id]);
    expect(all.find((l) => l.size.key === "5x10" && l.thickness.key === "20")?.openDemand).toBe(10);
    const forA = await colourStockLines([bw.id], { excludeRequestId: a.id });
    expect(forA.find((l) => l.size.key === "5x10" && l.thickness.key === "20")?.openDemand).toBe(4);
  });

  it("the upload preview carries the stock of every colour in the file", async () => {
    const colours = (await prisma.colour.findMany({ include: { series: true } })).map((c) => ({ id: c.id, name: c.name, code: c.code, seriesName: c.series.name }));
    const buf = await buildRequestTemplate({ colours, sizes: ["5×10"], thicknesses: ["20mm"], finishes: ["Polish"], blankRows: 5 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    ["03-12-2026", "Acme", "Ravi", "Brilliant White | Aurora | 1003", "5×10", "20mm", "Polish", 15].forEach((v, c) => (ws.getCell(5, 2 + c).value = v));
    const file = new File([Buffer.from(await wb.xlsx.writeBuffer())], "r.xlsx");
    const p = await previewUpload(file);
    expect(p.stock).toHaveLength(6);
    expect(p.stock.every((l) => l.colourId === bw.id)).toBe(true);
    // Preview never touches stock.
    expect((await prisma.stockItem.aggregate({ _sum: { quantity: true } }))._sum.quantity).toBe(10 + 13 + 20 + 8 + 12 + 3 + 50);
  });

  it("the request page gets the same breakdown", async () => {
    const r = await request("Acme", "Ravi", "2026-12-02", 15);
    const d = (await getRequestDetail(r.id))!;
    expect(d.stockLines).toHaveLength(6);
    expect(d.items[0]).toMatchObject({ sizeKey: "5x10", thicknessKey: "20", finishKey: "polish" });
  });
});

describe("request-time snapshot", () => {
  it("records the colour and the stock at entry, and keeps them after the colour master changes", async () => {
    const r = await request("Acme", "Ravi", "2026-12-02", 15);
    const item = await prisma.requestItem.findFirstOrThrow({ where: { requestId: r.id } });
    expect(item).toMatchObject({ colourNameAtEntry: "Brilliant White", seriesNameAtEntry: "Aurora", colourCodeAtEntry: "1003", stockAtEntry: 10 });

    await stock("1003", "5x10", "20mm", "Polish", 5); // stock changes later…
    await prisma.$transaction((tx) => updateColour(tx, bw.id, { name: "Brilliant White Pro", code: "1003", status: "ACTIVE" })); // …and the colour is renamed
    const d = (await getRequestDetail(r.id))!;
    expect(d.items[0]).toMatchObject({ colourName: "Brilliant White Pro", recordedAs: "Brilliant White | Aurora | 1003", stockAtEntry: 10 });
    expect(d.items[0].availability.available).toBe(15);
  });

  it("changing a line's spec records a fresh snapshot", async () => {
    const r = await request("Acme", "Ravi", "2026-12-02", 5);
    const item = await prisma.requestItem.findFirstOrThrow({ where: { requestId: r.id } });
    await updateRequestItem(item.id, { colourId: bw.id, size: "10x10", thickness: "20mm", finish: "Polish", quantity: 5, remarks: null });
    expect((await prisma.requestItem.findUniqueOrThrow({ where: { id: item.id } })).stockAtEntry).toBe(20);
  });
});

describe("Request History / Search", () => {
  beforeEach(async () => {
    await request("Acme Kitchens", "Ravi Kumar", "2026-01-10");
    await request("ACME Interiors", "Meera", "2026-06-15", 3, other.id);
    await request("Stone Co", "Ravi Kumar", "2026-11-20", 2, other.id);
    const done = await request("Stone Co", "Anil", "2026-12-01", 4);
    await prisma.sampleRequest.update({ where: { id: done.id }, data: { status: "DISPATCHED", transportMode: "COURIER", trackingNumber: "BD99" } });
  });
  const search = (q: Record<string, string>) => searchHistory(historyParams((k) => q[k]));

  it("customer search: partial and case-insensitive", async () => {
    const res = await search({ customer: "acme" });
    expect(res.requests.map((r) => r.customerName).sort()).toEqual(["ACME Interiors", "Acme Kitchens"]);
    expect(res.totals).toMatchObject({ requests: 2, lines: 2, requested: 18, issued: 0 });
  });

  it("salesperson search spans different customers", async () => {
    const res = await search({ salesperson: "RAVI" });
    expect(res.requests.map((r) => r.customerName)).toEqual(["Stone Co", "Acme Kitchens"]); // newest first
  });

  it("includes open (status not set) and dispatched requests, with transport details", async () => {
    const res = await search({ customer: "stone" });
    expect(res.requests.map((r) => r.status)).toEqual(["DISPATCHED", null]);
    expect(res.requests[0]).toMatchObject({ transportMode: "COURIER", trackingNumber: "BD99" });
    expect(res.requests[0].items[0]).toMatchObject({ colourName: "Brilliant White", seriesName: "Aurora", colourCode: "1003", size: "5×10", quantity: 4, remaining: 4 });
  });

  it("filters by date range and status, and ignores invalid filter values", async () => {
    expect((await search({ from: "2026-06-01", to: "2026-11-30" })).total).toBe(2);
    expect((await search({ status: "DISPATCHED" })).total).toBe(1);
    expect((await search({ status: "NONE" })).total).toBe(3); // Live Status not set yet
    expect((await search({ status: "NOT_A_STATUS" })).total).toBe(4);
  });

  it("reaches old requests through paging, across the whole database", async () => {
    const page1 = await search({ pageSize: "10" });
    expect(page1.total).toBe(4);
    for (let i = 0; i < 12; i++) await request(`Bulk ${i}`, "Ravi Kumar", "2026-12-02", 1);
    const p2 = await search({ salesperson: "ravi", pageSize: "10", page: "2" });
    expect(p2.total).toBe(14);
    // Newest first: 10 bulk requests on page 1, then the rest down to the oldest (January).
    expect(p2.requests.map((r) => r.customerName)).toEqual(["Bulk 1", "Bulk 0", "Stone Co", "Acme Kitchens"]);
  });
});

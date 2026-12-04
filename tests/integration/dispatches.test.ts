// Dispatch Tracking against real PostgreSQL: the register lists exactly the
// dispatches recorded on requests, with the right contents and totals, and
// every search / filter narrows it correctly.
import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as exportDispatches } from "@/app/api/export/dispatches/route";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { createColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { dispatchParams, listDispatches, type DispatchParams } from "@/lib/server/dispatches";
import { createStockEntry } from "@/lib/server/inventory";
import { createDispatch, createRequest } from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const P = (q: Partial<DispatchParams> = {}): DispatchParams => ({ page: 1, pageSize: 25, ...q });
const nos = async (q: Partial<DispatchParams>) => (await listDispatches(P(q))).rows.map((r) => r.dispatchNo);

let r1No: string;
let d: { d1: string; d2: string; d3: string };

// The data, by hand:
//   Stock: BW 5x10 = 30, Alabaster 5x10 = 10.
//   R1 10 Nov Acme Kitchens / Ravi Kumar: BW ×10, Alabaster ×4
//     D1 12 Nov Courier BD123456 : BW 6 (line 1), Alabaster 4 (line 2) = 10 pcs, remarks "First lot"
//     D2 20 Nov By hand, Suresh  : BW 4 = 4 pcs
//   R2 01 Dec Stone Co / Meera: BW ×5
//     D3 02 Dec no transport recorded: BW 5 = 5 pcs
//   R3 03 Dec Stone Co / Meera: BW ×2, never dispatched.
//   Totals: 3 dispatches, 19 pieces.
beforeAll(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
  await ensureStandardSpecs();
  const bw = await createColour(prisma, { seriesName: "Aurora", code: "1003", name: "Brilliant White" });
  const ala = await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
  await createStockEntry({
    kind: "RECEIPT",
    entryDate: "2026-11-01",
    rows: [
      { rowNumber: 1, colourText: "1003", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "30", remarks: "" },
      { rowNumber: 2, colourText: "3001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "10", remarks: "" },
    ],
  });
  const line = (colourId: string, quantity: number) => ({
    colourId,
    size: spec(normaliseSize("5x10")),
    thickness: spec(normaliseThickness("20mm")),
    finish: spec(normaliseFinish("Polish")),
    quantity,
  });
  const r1 = await createRequest({ requestDate: "2026-11-10", customerName: "Acme Kitchens", salesperson: "Ravi Kumar", source: "FORM", lines: [line(bw.id, 10), line(ala.id, 4)] });
  const r2 = await createRequest({ requestDate: "2026-12-01", customerName: "Stone Co", salesperson: "Meera", source: "FORM", lines: [line(bw.id, 5)] });
  await createRequest({ requestDate: "2026-12-03", customerName: "Stone Co", salesperson: "Meera", source: "FORM", lines: [line(bw.id, 2)] });
  r1No = (await prisma.sampleRequest.findUniqueOrThrow({ where: { id: r1.id } })).requestNo;

  const items1 = await prisma.requestItem.findMany({ where: { requestId: r1.id }, orderBy: { lineNo: "asc" } });
  const items2 = await prisma.requestItem.findMany({ where: { requestId: r2.id } });
  const none = { trackingNumber: null, handPersonName: null, transportOther: null, remarks: null, markDispatched: true };
  const d1 = await createDispatch({
    ...none,
    requestId: r1.id,
    idempotencyKey: "dt-1",
    dispatchDate: "2026-11-12",
    transportMode: "COURIER",
    trackingNumber: "BD123456",
    remarks: "First lot",
    // Alabaster first, to check the lines come back in line order.
    lines: [
      { requestItemId: items1[1].id, quantity: 4 },
      { requestItemId: items1[0].id, quantity: 6 },
    ],
  });
  const d2 = await createDispatch({
    ...none,
    requestId: r1.id,
    idempotencyKey: "dt-2",
    dispatchDate: "2026-11-20",
    transportMode: "BY_HAND",
    handPersonName: "Suresh",
    lines: [{ requestItemId: items1[0].id, quantity: 4 }],
  });
  const d3 = await createDispatch({
    ...none,
    requestId: r2.id,
    idempotencyKey: "dt-3",
    dispatchDate: "2026-12-02",
    transportMode: null,
    lines: [{ requestItemId: items2[0].id, quantity: 5 }],
  });
  d = { d1: d1.dispatchNo, d2: d2.dispatchNo, d3: d3.dispatchNo };
});

describe("Dispatch Tracking", () => {
  it("lists every dispatch, newest first, with what was in it", async () => {
    const all = await listDispatches(P());
    expect(all.total).toBe(3);
    expect(all.pieces).toBe(19);
    expect(all.rows.map((r) => r.dispatchNo)).toEqual([d.d3, d.d2, d.d1]);

    const one = all.rows[2];
    expect(one).toMatchObject({
      transportMode: "COURIER",
      trackingNumber: "BD123456",
      remarks: "First lot",
      pieces: 10,
      request: { requestNo: r1No, customerName: "Acme Kitchens", salesperson: "Ravi Kumar", status: "DISPATCHED" },
    });
    expect(one.lines.map((l) => [l.lineNo, l.colourName, l.colourCode, l.size, l.quantity])).toEqual([
      [1, "Brilliant White", "1003", "5×10", 6],
      [2, "Alabaster", "3001", "5×10", 4],
    ]);
    expect(all.rows[0]).toMatchObject({ transportMode: null, pieces: 5, request: { customerName: "Stone Co" } });
  });

  it("agrees with the stock deductions and the issued quantities", async () => {
    const issued = await prisma.requestItem.aggregate({ _sum: { issuedQty: true } });
    const deducted = await prisma.stockTransaction.aggregate({ where: { type: "DEDUCTION" }, _sum: { quantity: true } });
    expect([issued._sum.issuedQty, deducted._sum.quantity]).toEqual([19, 19]);
  });

  it("searches numbers, names, tracking numbers and remarks, case-insensitively", async () => {
    expect(await nos({ q: "bd1234" })).toEqual([d.d1]);
    expect(await nos({ q: "SURESH" })).toEqual([d.d2]);
    expect(await nos({ q: "stone" })).toEqual([d.d3]);
    expect(await nos({ q: "ravi" })).toEqual([d.d2, d.d1]);
    expect(await nos({ q: r1No })).toEqual([d.d2, d.d1]);
    expect(await nos({ q: d.d2 })).toEqual([d.d2]);
    expect(await nos({ q: "first lot" })).toEqual([d.d1]);
    expect(await nos({ q: "nobody" })).toEqual([]);
  });

  it("filters by transport (including not recorded) and dispatch date, with totals to match", async () => {
    expect(await nos({ transport: "COURIER" })).toEqual([d.d1]);
    expect(await nos({ transport: "NONE" })).toEqual([d.d3]);
    expect(await nos({ transport: "CONTAINER" })).toEqual([]);
    expect(await nos({ from: "2026-11-15", to: "2026-11-30" })).toEqual([d.d2]);
    expect(await nos({ from: "2026-11-20" })).toEqual([d.d3, d.d2]); // inclusive
    expect(await nos({ to: "2026-11-12" })).toEqual([d.d1]);
    const acme = await listDispatches(P({ q: "acme" }));
    expect([acme.total, acme.pieces]).toEqual([2, 14]);
  });

  it("pages the rows but totals every match", async () => {
    const page2 = await listDispatches(P({ page: 2, pageSize: 2 }));
    expect(page2.rows.map((r) => r.dispatchNo)).toEqual([d.d1]);
    expect([page2.total, page2.pieces]).toEqual([3, 19]);
  });

  it("reads only valid filters from the URL", () => {
    const q = (o: Record<string, string>) => dispatchParams((k) => o[k]);
    expect(q({ transport: "BY_HAND", from: "2026-11-01", page: "2", pageSize: "50" })).toMatchObject({ transport: "BY_HAND", from: "2026-11-01", page: 2, pageSize: 50 });
    expect(q({ transport: "NONE" }).transport).toBe("NONE");
    expect(q({ transport: "TRUCK", from: "not a date", page: "-1", pageSize: "7" })).toMatchObject({ transport: undefined, from: undefined, page: 1, pageSize: 25 });
    expect(q({ q: "   " }).q).toBeUndefined();
  });

  it("exports one row per colour line sent, with the screen's filters", async () => {
    const res = await exportDispatches(new NextRequest("http://localhost/api/export/dispatches?q=acme"));
    expect(res.headers.get("Content-Disposition")).toMatch(/Dispatch-Tracking-\d{4}-\d{2}-\d{2}\.xlsx/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const ws = wb.worksheets[0];
    const values: unknown[][] = [];
    ws.eachRow((row) => values.push((row.values as unknown[]).slice(1)));
    const header = values.findIndex((r) => r[0] === "Dispatch No.");
    expect(header).toBeGreaterThanOrEqual(0);
    const cols = values[header] as string[];
    const rows = values.slice(header + 1).filter((r) => r[0]);
    const col = (name: string) => rows.map((r) => r[cols.indexOf(name)]);
    expect(col("Dispatch No.")).toEqual([d.d2, d.d1, d.d1]);
    expect(col("Colour Name")).toEqual(["Brilliant White", "Brilliant White", "Alabaster"]);
    expect(col("Pieces Sent")).toEqual([4, 6, 4]);
    expect(col("Tracking No. / Person")).toEqual(["Suresh", "BD123456", "BD123456"]);
    expect(col("Mode of Transport")).toEqual(["By Hand", "Courier", "Courier"]);
  });
});

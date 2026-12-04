// Sampling MIS & Reports against real PostgreSQL: every KPI, chart series and
// report is checked against figures worked out by hand from a small, known
// set of requests, dispatches and stock movements.
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { parseMisFilters } from "@/lib/domain/mis";
import { MIS_REPORTS } from "@/lib/domain/mis-reports";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { totalsOf } from "@/lib/domain/report-table";
import { reportToXlsx } from "@/lib/excel/report-excel";
import { reportToPdf } from "@/lib/pdf/report-pdf";
import { createColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry } from "@/lib/server/inventory";
import { getMisDashboard, scopeTotals, stockTotals } from "@/lib/server/mis/dashboard";
import { buildReportExport } from "@/lib/server/mis/export";
import { loadReport } from "@/lib/server/mis/reports";
import { createDispatch, createRequest, patchRequest } from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const S = (s: string) => spec(normaliseSize(s));
const T20 = spec(normaliseThickness("20mm"));
const POLISH = spec(normaliseFinish("Polish"));
const TODAY = "2026-12-04";
const filters = (q: Record<string, string>) => parseMisFilters((k) => q[k], TODAY);
const ALL = { period: "all" };

let bw: { id: string }, ala: { id: string }, aurora: string;

// The data, by hand:
//   Stock: 01 Nov receipt BW 5x10 = 20, Alabaster 5x10 = 10. 15 Nov adjustment Alabaster +3.
//   R1 10 Nov  Acme Kitchens / Ravi Kumar : BW 5x10 ×10, Alabaster 5x10 ×4 → dispatched in full 12 Nov
//   R2 20 Nov  ACME KITCHENS / Meera      : BW 8x12 ×3 (never stocked)   → marked Completed, nothing issued
//   R3 02 Dec  Stone Co / Ravi Kumar      : BW 5x10 ×6                    → pending
//   R4 03 Dec  Stone Co / Meera           : BW 10x10 ×5 (never stocked)   → pending
//   Totals: 4 requests, 5 lines, 28 requested, 14 issued, 11 pending, 3 closed unissued, 50% fulfilled.
//   Stock now: BW 5x10 = 10, Alabaster 5x10 = 9 → 19 pcs.
beforeAll(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
  await ensureStandardSpecs();
  bw = await createColour(prisma, { seriesName: "Aurora", code: "1003", name: "Brilliant White" });
  ala = await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
  await createColour(prisma, { seriesName: "Aurora", code: "1099", name: "Never Asked" });
  aurora = (await prisma.series.findFirstOrThrow({ where: { name: "Aurora" } })).id;

  await createStockEntry({
    kind: "RECEIPT",
    entryDate: "2026-11-01",
    rows: [
      { rowNumber: 1, colourText: "1003", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "20", remarks: "" },
      { rowNumber: 2, colourText: "3001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "10", remarks: "" },
    ],
  });
  const line = (colourId: string, size: string, quantity: number) => ({ colourId, size: S(size), thickness: T20, finish: POLISH, quantity });
  const r1 = await createRequest({ requestDate: "2026-11-10", customerName: "Acme Kitchens", salesperson: "Ravi Kumar", source: "FORM", lines: [line(bw.id, "5x10", 10), line(ala.id, "5x10", 4)] });
  const r2 = await createRequest({ requestDate: "2026-11-20", customerName: "ACME KITCHENS", salesperson: "Meera", source: "UPLOAD", lines: [line(bw.id, "8x12", 3)] });
  await createRequest({ requestDate: "2026-12-02", customerName: "Stone Co", salesperson: "Ravi Kumar", source: "FORM", lines: [line(bw.id, "5x10", 6)] });
  await createRequest({ requestDate: "2026-12-03", customerName: "Stone Co", salesperson: "Meera", source: "FORM", lines: [line(bw.id, "10x10", 5)] });

  const items = await prisma.requestItem.findMany({ where: { requestId: r1.id } });
  await createDispatch({
    requestId: r1.id,
    idempotencyKey: "mis-r1",
    dispatchDate: "2026-11-12",
    transportMode: "COURIER",
    trackingNumber: "BD1",
    handPersonName: null,
    transportOther: null,
    remarks: null,
    lines: items.map((i) => ({ requestItemId: i.id, quantity: i.quantity })),
    markDispatched: true,
  });
  await patchRequest(r2.id, { status: "COMPLETED" });
  await createStockEntry({
    kind: "ADJUSTMENT",
    entryDate: "2026-11-15",
    rows: [{ rowNumber: 1, colourText: "3001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "3", direction: "IN", remarks: "Recount" }],
  });
});

describe("KPIs", () => {
  it("quantities and request counts, without double counting", async () => {
    const t = await scopeTotals(filters(ALL));
    expect(t).toMatchObject({ requests: 4, lines: 5, requested: 28, issued: 14, pending: 11, closedUnissued: 3, fulfilment: 50 });
    // Same figures as the request tables themselves (Request Management).
    const agg = await prisma.requestItem.aggregate({ _sum: { quantity: true, issuedQty: true }, _count: { _all: true } });
    expect([t.requested, t.issued, t.lines]).toEqual([agg._sum.quantity, agg._sum.issuedQty, agg._count._all]);
    expect(t.requests).toBe(await prisma.sampleRequest.count());
  });

  it("available stock is current on-hand stock, with open demand alongside", async () => {
    expect(await stockTotals(filters(ALL))).toEqual({ pieces: 19, specs: 2, openDemand: 11 });
    expect(await stockTotals(filters({ ...ALL, series: aurora }))).toEqual({ pieces: 10, specs: 1, openDemand: 11 });
    expect((await prisma.stockItem.aggregate({ _sum: { quantity: true } }))._sum.quantity).toBe(19);
  });

  it("every filter narrows the same lines", async () => {
    const t = async (q: Record<string, string>) => {
      const x = await scopeTotals(filters({ ...ALL, ...q }));
      return [x.requests, x.requested, x.issued];
    };
    expect(await t({ colour: bw.id })).toEqual([4, 24, 10]); // R1 counts once, only its BW line's pieces
    expect(await t({ series: aurora })).toEqual([4, 24, 10]);
    expect(await t({ colour: ala.id })).toEqual([1, 4, 4]);
    expect(await t({ customer: "acme kitchens" })).toEqual([2, 17, 14]); // both spellings, case-insensitive
    expect(await t({ salesperson: "RAVI KUMAR" })).toEqual([2, 20, 14]);
    expect(await t({ customer: "Acme" })).toEqual([0, 0, 0]); // exact name, not "contains"
    expect(await t({ period: "custom", from: "2026-12-01" })).toEqual([2, 11, 0]);
    expect(await t({ period: "this_month" })).toEqual([2, 11, 0]);
    expect(await t({ period: "last_month" })).toEqual([2, 17, 14]);
    expect(await t({ period: "this_month", salesperson: "meera" })).toEqual([1, 5, 0]);
  });
});

describe("charts", () => {
  it("trend fills empty weeks and stops at today", async () => {
    const d = await getMisDashboard(filters({ period: "custom", from: "2026-11-09", to: "2026-12-31" }), "week");
    expect(d.trend.granularity).toBe("week");
    expect(d.trend.points.map((p) => [p.bucket, p.requests, p.requested, p.issued])).toEqual([
      ["2026-11-09", 1, 14, 14],
      ["2026-11-16", 1, 3, 0],
      ["2026-11-23", 0, 0, 0],
      ["2026-11-30", 2, 11, 0],
    ]);
  });

  it("most requested colours, salespersons and statuses", async () => {
    const d = await getMisDashboard(filters(ALL), null);
    expect(d.topColours.map((c) => [c.name, c.requested, c.requests])).toEqual([
      ["Brilliant White", 24, 4],
      ["Alabaster", 4, 1],
    ]);
    expect(d.salespersons.map((s) => [s.name, s.requests, s.requested, s.issued])).toEqual([
      ["Ravi Kumar", 2, 20, 14],
      ["Meera", 2, 8, 0],
    ]);
    expect(d.statuses).toEqual([
      { status: "PENDING", requests: 2 },
      { status: "COMPLETED", requests: 1 },
      { status: "DISPATCHED", requests: 1 },
      { status: "OTHER", requests: 0 },
    ]);
  });
});

describe("reports", () => {
  it("colour-wise: ranked by demand; unrequested colours on request", async () => {
    const r = await loadReport("colours", filters(ALL));
    expect(r.rows.map((x) => [x.rank, x.colour, x.requests, x.requested, x.issued, x.pending, x.stock])).toEqual([
      [1, "Brilliant White", 4, 24, 10, 11, 10],
      [2, "Alabaster", 1, 4, 4, 0, 9],
    ]);
    expect(totalsOf(r.rows, MIS_REPORTS.colours.columns)).toMatchObject({ requested: 28, issued: 14, pending: 11, fulfilment: 50, share: 100 });
    const all = await loadReport("colours", filters(ALL), { show: "all" });
    expect(all.rows.find((x) => x.colour === "Never Asked")).toMatchObject({ rank: null, requested: 0 });
  });

  it("series-wise: every series, demand summed line by line", async () => {
    const r = await loadReport("series", filters(ALL));
    expect(r.rows.map((x) => [x.series, x.colours, x.coloursRequested, x.requests, x.requested, x.topColour])).toEqual([
      ["Aurora", 2, 1, 4, 24, "Brilliant White (1003)"],
      ["Nebula", 1, 1, 1, 4, "Alabaster (3001)"],
    ]);
  });

  it("customer-wise: names grouped case-insensitively, linked to their history", async () => {
    const r = await loadReport("customers", filters(ALL));
    expect(r.rows.map((x) => [x.customer, x.requests, x.openRequests, x.lines, x.requested, x.issued, x.salespersons, x.firstDate, x.lastDate])).toEqual([
      ["ACME KITCHENS", 2, 0, 3, 17, 14, "Meera, Ravi Kumar", "2026-11-10", "2026-11-20"],
      ["Stone Co", 2, 2, 2, 11, 0, "Meera, Ravi Kumar", "2026-12-02", "2026-12-03"],
    ]);
    expect(r.rows[0].historyHref).toBe("/history?customer=ACME%20KITCHENS");
    expect(totalsOf(r.rows, MIS_REPORTS.customers.columns)).toMatchObject({ requests: 4, requested: 28 });
  });

  it("salesperson-wise: requests by status and customers served", async () => {
    const r = await loadReport("salespersons", filters(ALL));
    expect(r.rows.map((x) => [x.salesperson, x.requests, x.openRequests, x.completedRequests, x.dispatchedRequests, x.customers, x.requested, x.issued, x.fulfilment])).toEqual([
      ["Ravi Kumar", 2, 1, 0, 1, 2, 20, 14, 70],
      ["Meera", 2, 1, 1, 0, 2, 8, 0, 0],
    ]);
  });

  it("stock movement: opening + added + adjusted − issued = closing, shortages and short-at-request", async () => {
    const r = await loadReport("stock", filters({ period: "custom", from: "2026-11-11", to: "2026-11-30" }));
    const row = (colour: string, size: string) => r.rows.find((x) => x.colour === colour && x.size === size)!;
    expect(row("Brilliant White", "5×10")).toMatchObject({ opening: 20, added: 0, adjusted: 0, issued: 10, closing: 10, stock: 10, openDemand: 6, shortage: 0 });
    expect(row("Alabaster", "5×10")).toMatchObject({ opening: 10, added: 0, adjusted: 3, issued: 4, closing: 9, stock: 9 });
    expect(row("Brilliant White", "8×12")).toMatchObject({ linesRequested: 1, requested: 3, shortAtRequest: 1, state: "Short when requested" });
    expect(row("Brilliant White", "10×10")).toMatchObject({ openDemand: 5, shortage: 5, state: "Short now" });
    for (const x of r.rows) expect(Number(x.opening) + Number(x.added) + Number(x.adjusted) - Number(x.issued)).toBe(x.closing);

    expect((await loadReport("stock", filters({ period: "custom", from: "2026-11-11", to: "2026-11-30" }), { view: "short" })).rows.map((x) => x.size)).toEqual(["10×10"]);
    const all = await loadReport("stock", filters(ALL));
    expect(all.rows.find((x) => x.colour === "Brilliant White" && x.size === "5×10")).toMatchObject({ opening: 0, added: 20, issued: 10, closing: 10 });
  });

  it("stock movement with a customer filter: only that customer's demand and issues", async () => {
    const r = await loadReport("stock", filters({ ...ALL, customer: "stone co" }));
    expect(r.rows.map((x) => [x.size, x.requested, x.issued]).sort()).toEqual([
      ["10×10", 5, 0],
      ["5×10", 6, 0],
    ]);
  });
});

describe("exports", () => {
  it("follow the screen: filters, search, sort, totals", async () => {
    const q: Record<string, string> = { period: "all", q: "stone", sort: "requested", dir: "asc" };
    const e = await buildReportExport("customers", (k) => q[k]);
    expect(e.rows.map((r) => r.customer)).toEqual(["Stone Co"]);
    expect(e.totals).toMatchObject({ requested: 11, requests: 2 });
    expect(e.filters).toEqual(["Period: All Time", 'Search: "stone" (1 of 2 rows)', "Sorted by Requested (pcs), lowest first"]);
  });

  it("produce a real Excel workbook and PDF", async () => {
    const e = await buildReportExport("stock", (k) => ({ period: "all" })[k as "period"]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await reportToXlsx(e)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Report")!;
    expect(ws.getCell(1, 1).value).toBe("Stock Movement & Shortage Report");
    // The header row is the one the autofilter sits on; the data and a totals row follow it.
    const headerAt = Number(/^[A-Z]+(\d+):/.exec(String(ws.autoFilter))?.[1]);
    expect(ws.getRow(headerAt).getCell(1).value).toBe("Series");
    expect(ws.getRow(headerAt + e.rows.length + 1).getCell(1).value).toBe("Total");
    expect(wb.getWorksheet("Notes")).toBeTruthy();
    const pdf = await PDFDocument.load(await reportToPdf(e));
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    expect(pdf.getTitle()).toBe("Stock Movement & Shortage Report");
  });
});

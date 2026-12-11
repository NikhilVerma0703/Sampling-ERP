// Stock Balance against real PostgreSQL: catalogue order (Series → Colour → Size →
// Thickness → Finish) with numbering that runs across pages, under every filter.
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as exportStock } from "@/app/api/export/inventory/route";
import { GET as exportRequests } from "@/app/api/export/requests/route";
import { groupNumber } from "@/lib/domain/stock-groups";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecNormalised } from "@/lib/domain/normalize";
import { createColour } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry, listStock, type StockRow } from "@/lib/server/inventory";
import { createRequest } from "@/lib/server/requests";
import { ensureStandardSpecs } from "@/lib/server/specs";

const spec = (r: { ok: boolean; spec?: SpecNormalised }) => r.spec!;
const label = (r: StockRow) => `${r.group ? groupNumber(r.group, "size") : "-"} ${r.colourName} ${r.size} ${r.thickness} ${r.finish}`;

// Entered deliberately out of order. Series were created Aurora first, then Nebula.
//   Aurora: 1001 Echo White, 1003 Brilliant White, 1010 Calacatta Gold   Nebula: 3001 Alabaster
const STOCK: [string, string, string, string, number][] = [
  ["3001", "8x12", "20mm", "Polish", 4],
  ["1010", "5x10", "20mm", "Polish", 6],
  ["1001", "8x12", "8mm", "Leather", 6],
  ["1001", "5x10", "8mm", "Suede", 14],
  ["1003", "5x10", "20mm", "Polish", 5],
  ["1001", "7x3.5", "20mm", "Polish", 16],
  ["1001", "5x10", "20mm", "Honed", 57],
  ["1001", "5x10", "20mm", "Polish", 27],
  ["1001", "8x12", "20mm", "Polish", 9],
  ["3001", "5x10", "20mm", "Polish", 0],
  ["3001", "10x10", "20mm", "Polish", 2],
  ["3001", "7x3.5", "20mm", "Polish", 3],
];

let nebula: string;

beforeAll(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE dispatch_lines, dispatches, stock_transactions, request_items, sample_requests, request_uploads,
              stock_entries, stock_items, audit_logs, counters, colours, series, spec_options RESTART IDENTITY CASCADE`,
  );
  await ensureStandardSpecs();
  // Colours added out of order too: the code decides the order, not entry time.
  await createColour(prisma, { seriesName: "Aurora", code: "1010", name: "Calacatta Gold" });
  await createColour(prisma, { seriesName: "Nebula", code: "3001", name: "Alabaster" });
  const echo = await createColour(prisma, { seriesName: "Aurora", code: "1001", name: "Echo White" });
  await createColour(prisma, { seriesName: "Aurora", code: "1003", name: "Brilliant White" });
  await prisma.series.update({ where: { nameKey: "aurora" }, data: { sortOrder: 1 } });
  nebula = (await prisma.series.update({ where: { nameKey: "nebula" }, data: { sortOrder: 2 } })).id;

  const withStock = STOCK.filter((s) => s[4] > 0);
  await createStockEntry({
    kind: "OPENING",
    entryDate: "2026-11-01",
    rows: withStock.map(([code, size, thickness, finish, qty], i) => ({ rowNumber: i + 1, colourText: code, size, thickness, finish, quantity: String(qty), remarks: "" })),
  });
  // Alabaster 5×10 exists with 0 pcs: received, then adjusted out.
  await createStockEntry({ kind: "RECEIPT", entryDate: "2026-11-02", rows: [{ rowNumber: 1, colourText: "3001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "2", remarks: "" }] });
  await createStockEntry({ kind: "ADJUSTMENT", entryDate: "2026-11-03", rows: [{ rowNumber: 1, colourText: "3001", size: "5x10", thickness: "20mm", finish: "Polish", quantity: "2", direction: "OUT", remarks: "Broken" }] });
  // Open demand larger than stock on Echo White 8×12 20mm Polish (9 in stock, 12 asked).
  await createRequest({
    requestDate: "2026-11-05",
    customerName: "Stone Co",
    salesperson: "Meera",
    source: "FORM",
    lines: [{ colourId: echo.id, size: spec(normaliseSize("8x12")), thickness: spec(normaliseThickness("20mm")), finish: spec(normaliseFinish("Polish")), quantity: 12 }],
  });
});

describe("Stock Balance order and numbering", () => {
  it("lists series by series, colour by colour (by code), size by size, then thickness and finish", async () => {
    const res = await listStock({ all: true });
    expect(res.grouped).toBe(true);
    expect(res.rows.map(label)).toEqual([
      "1.1.1 Echo White 5×10 20mm Polish",
      "1.1.1 Echo White 5×10 20mm Honed",
      "1.1.1 Echo White 5×10 8mm Suede",
      "1.1.2 Echo White 8×12 20mm Polish",
      "1.1.2 Echo White 8×12 8mm Leather",
      "1.1.3 Echo White 7×3.5 20mm Polish",
      "1.2.1 Brilliant White 5×10 20mm Polish",
      "1.3.1 Calacatta Gold 5×10 20mm Polish",
      "2.1.1 Alabaster 5×10 20mm Polish",
      "2.1.2 Alabaster 8×12 20mm Polish",
      "2.1.3 Alabaster 7×3.5 20mm Polish",
      "2.1.4 Alabaster 10×10 20mm Polish",
    ]);
    const first = res.rows[0].group!;
    expect(first.series).toEqual({ colours: 3, combinations: 8, pieces: 140 });
    expect(first.colour).toEqual({ combinations: 6, pieces: 129 });
    expect(res.rows[8].group!.series).toEqual({ colours: 1, combinations: 4, pieces: 9 });
  });

  it("pages after numbering, so a page can start part-way through a colour", async () => {
    const all = (await listStock({ all: true })).rows;
    const p1 = await listStock({ page: 1, pageSize: 10 });
    const p2 = await listStock({ page: 2, pageSize: 10 });
    expect([p1.total, p1.rows.length, p2.rows.length]).toEqual([12, 10, 2]);
    expect([...p1.rows, ...p2.rows].map((r) => r.id)).toEqual(all.map((r) => r.id));
    // Page 2 opens inside Alabaster: the numbers carry on, and the screen repeats the headings as "(continued)".
    expect(p2.rows.map(label)).toEqual(["2.1.3 Alabaster 7×3.5 20mm Polish", "2.1.4 Alabaster 10×10 20mm Polish"]);
    expect(p2.rows[0].group).toMatchObject({ seriesStart: false, colourStart: false, sizeStart: true, series: { combinations: 4, pieces: 9 } });
  });

  it("numbers what the filters leave, with totals for those rows", async () => {
    const neb = await listStock({ seriesId: nebula, all: true });
    expect(neb.rows.map(label)).toEqual([
      "1.1.1 Alabaster 5×10 20mm Polish",
      "1.1.2 Alabaster 8×12 20mm Polish",
      "1.1.3 Alabaster 7×3.5 20mm Polish",
      "1.1.4 Alabaster 10×10 20mm Polish",
    ]);

    const out = await listStock({ stock: "out", all: true });
    expect(out.rows.map(label)).toEqual(["1.1.1 Alabaster 5×10 20mm Polish"]);

    const short = await listStock({ stock: "short", all: true });
    expect(short.rows.map(label)).toEqual(["1.1.1 Echo White 8×12 20mm Polish"]);
    expect(short.rows[0]).toMatchObject({ quantity: 9, openDemand: 12, free: -3 });

    const whites = await listStock({ q: "white", all: true });
    expect(whites.rows[0].group!.series).toEqual({ colours: 2, combinations: 7, pieces: 134 });
  });

  it("filters by colour (the All colours dropdown), alone or with its series", async () => {
    const echoId = (await prisma.colour.findFirstOrThrow({ where: { code: "1001" } })).id;
    const echo = await listStock({ colourId: echoId, all: true });
    expect(echo.rows.map(label)).toEqual([
      "1.1.1 Echo White 5×10 20mm Polish",
      "1.1.1 Echo White 5×10 20mm Honed",
      "1.1.1 Echo White 5×10 8mm Suede",
      "1.1.2 Echo White 8×12 20mm Polish",
      "1.1.2 Echo White 8×12 8mm Leather",
      "1.1.3 Echo White 7×3.5 20mm Polish",
    ]);
    expect(echo.rows[0].group!.series).toEqual({ colours: 1, combinations: 6, pieces: 129 });
    // A colour from another series than the one picked: nothing matches.
    expect((await listStock({ seriesId: nebula, colourId: echoId, all: true })).rows).toEqual([]);
  });

  it("sorting by a column gives a flat list without group numbers", async () => {
    const res = await listStock({ sort: "quantity", dir: "desc", page: 1, pageSize: 10 });
    expect(res.grouped).toBe(false);
    expect(res.rows.map((r) => r.quantity)).toEqual([57, 27, 16, 14, 9, 6, 6, 5, 4, 3]);
    expect(res.rows.every((r) => !r.group)).toBe(true);
    // An unknown sort key falls back to catalogue order.
    expect((await listStock({ sort: "nonsense" })).grouped).toBe(true);
  });

  it("exports in the same order with each row's S.No", async () => {
    const res = await exportStock(new NextRequest("http://localhost/api/export/inventory"));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const ws = wb.worksheets[0];
    const values: unknown[][] = [];
    ws.eachRow((r) => values.push((r.values as unknown[]).slice(1)));
    expect(values[0].slice(0, 4)).toEqual(["S.No", "Series", "Colour Code", "Colour Name"]);
    expect(values.slice(1).map((r) => `${r[0]} ${r[3]} ${r[5]}`)).toEqual([
      "1.1.1 Echo White 5×10",
      "1.1.1 Echo White 5×10",
      "1.1.1 Echo White 5×10",
      "1.1.2 Echo White 8×12",
      "1.1.2 Echo White 8×12",
      "1.1.3 Echo White 7×3.5",
      "1.2.1 Brilliant White 5×10",
      "1.3.1 Calacatta Gold 5×10",
      "2.1.1 Alabaster 5×10",
      "2.1.2 Alabaster 8×12",
      "2.1.3 Alabaster 7×3.5",
      "2.1.4 Alabaster 10×10",
    ]);
  });
});

describe("Download Excel (.xlsx) / Download PDF", () => {
  const xlsxRows = async (res: Response) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const ws = wb.worksheets[0];
    const rows: unknown[][] = [];
    ws.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
    return { ws, header: rows[0], rows: rows.slice(1) };
  };

  it("Stock Balance: only the filtered records, ruled and aligned, in both formats", async () => {
    const { ws, header, rows } = await xlsxRows(await exportStock(new NextRequest(`http://localhost/api/export/inventory?seriesId=${nebula}`)));
    expect(header.slice(0, 4)).toEqual(["S.No", "Series", "Colour Code", "Colour Name"]);
    expect(rows.map((r) => `${r[0]} ${r[3]} ${r[5]}`)).toEqual(["1.1.1 Alabaster 5×10", "1.1.2 Alabaster 8×12", "1.1.3 Alabaster 7×3.5", "1.1.4 Alabaster 10×10"]);
    expect(ws.getRow(2).getCell(1).border?.top?.style).toBe("thin");
    expect(ws.getRow(2).getCell(9).alignment?.horizontal).toBe("right");
    expect(ws.pageSetup.orientation).toBe("landscape");

    const res = await exportStock(new NextRequest(`http://localhost/api/export/inventory?seriesId=${nebula}&format=pdf`));
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="Stock-Balance-\d{4}-\d{2}-\d{2}\.pdf"$/);
    const pdf = await PDFDocument.load(await res.arrayBuffer());
    expect(pdf.getTitle()).toBe("Stock Balance");
    expect(pdf.getPageCount()).toBe(1);
  });

  it("Requests: only the filtered requests' lines, in both formats", async () => {
    const echo = await prisma.colour.findFirstOrThrow({ where: { code: "1001" } });
    await createRequest({
      requestDate: "2026-11-06",
      customerName: "Lotus Interiors",
      salesperson: "Ravi",
      source: "FORM",
      lines: [{ colourId: echo.id, size: spec(normaliseSize("5x10")), thickness: spec(normaliseThickness("20mm")), finish: spec(normaliseFinish("Polish")), quantity: 3 }],
    });
    const all = await xlsxRows(await exportRequests(new NextRequest("http://localhost/api/export/requests")));
    expect(all.rows.map((r) => r[3])).toEqual(["Ravi", "Meera"]);

    const meera = await xlsxRows(await exportRequests(new NextRequest("http://localhost/api/export/requests?salesperson=Meera")));
    expect(meera.rows.map((r) => [r[2], r[3], r[11]])).toEqual([["Stone Co", "Meera", 12]]);

    const res = await exportRequests(new NextRequest("http://localhost/api/export/requests?salesperson=Meera&format=pdf"));
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect((await PDFDocument.load(await res.arrayBuffer())).getTitle()).toBe("Sample Requests");
  });
});

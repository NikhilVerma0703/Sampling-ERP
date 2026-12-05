// Round trip: the template the ERP hands out → filled like a salesperson
// would → read back by the upload parser.
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { ColourMatcher, type ColourRef } from "@/lib/domain/colours";
import { validateRequestRows } from "@/lib/domain/request-rows";
import { parseColourMaster } from "@/lib/excel/master-parser";
import { parseRequestWorkbook } from "@/lib/excel/request-parser";
import { buildRequestTemplate, REQUEST_SHEET_NAME } from "@/lib/excel/request-template";
import { validateStockRows } from "@/lib/domain/stock-rows";
import { buildStockTemplate, parseStockWorkbook, STOCK_SHEET_NAME } from "@/lib/excel/stock-excel";

const colours: ColourRef[] = [
  { id: "c1", name: "Echo White", code: "1001", seriesName: "Aurora" },
  { id: "c2", name: "Alabaster", code: "3001", seriesName: "Nebula" },
  { id: "c3", name: "Super White", code: null, seriesName: "Aurora" },
];
const lists = { sizes: ["5×10", "8×12", "7×3.5", "10×10"], thicknesses: ["20mm", "8mm"], finishes: ["Polish", "Leather", "Honed", "Suede"] };

async function fill(buf: Buffer, rows: (string | number | Date | null)[][]) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
  rows.forEach((r, i) => r.forEach((v, c) => (ws.getCell(5 + i, 2 + c).value = v)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("request template", () => {
  it("has the form sheet, dropdowns and validation", async () => {
    const buf = await buildRequestTemplate({ colours, ...lists, blankRows: 20 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Request Form", "Colour List", "Instructions", "Lists"]);
    const ws = wb.getWorksheet("Request Form")!;
    expect(ws.getRow(4).values).toContain("Colour Name");
    expect(ws.getCell("E5").dataValidation).toMatchObject({ type: "list", errorStyle: "warning" });
    expect(ws.getCell("I5").dataValidation).toMatchObject({ type: "whole" });
    expect(wb.getWorksheet("Colour List")!.getCell("D2").value).toBe("Super White | Aurora"); // sorted Series → Code → Name; no-code colours last in series
  });

  it("round-trips: a filled template is read back row by row, grouped into requests", async () => {
    const blank = await buildRequestTemplate({ colours, ...lists, blankRows: 50 });
    const d = new Date(Date.UTC(2026, 11, 3));
    const filled = await fill(blank, [
      [d, "Acme Kitchens", "Ravi", "Echo White | Aurora | 1001", "5×10", "20mm", "Polish", 4, "urgent"],
      [d, "Acme Kitchens", "Ravi", "Echo White | Aurora | 1001", "8×12", "20mm", "Leather", 2, null],
      [d, "Acme Kitchens", "Ravi", "3001", "10x5", "2cm", "polished", 1, null],
      [null, null, null, null, null, null, null, null, null], // blank row in between
      ["04-12-2026", "Stone Co", "Meera", "Super White | Aurora", "12x24", "15mm", "Matt", 6, null],
    ]);
    const parsed = await parseRequestWorkbook(filled);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([5, 6, 7, 9]);
    expect(parsed.blankRowsSkipped).toBe(1);
    expect(parsed.rows[0]).toMatchObject({ requestDate: "2026-12-03", customerName: "Acme Kitchens", quantity: "4", remarks: "urgent" });

    const result = validateRequestRows(parsed.rows, new Set(), {
      matcher: new ColourMatcher(colours),
      specs: [
        ...lists.sizes.map((v) => ({ kind: "SIZE" as const, value: v, valueKey: v.replace("×", "x") })),
        { kind: "THICKNESS", value: "20mm", valueKey: "20" },
        { kind: "THICKNESS", value: "8mm", valueKey: "8" },
        ...lists.finishes.map((v) => ({ kind: "FINISH" as const, value: v, valueKey: v.toLowerCase() })),
      ],
    });
    expect(result.summary).toMatchObject({ totalRows: 4, validRows: 4, errorRows: 0, requestCount: 2 });
    expect(result.rows[2].values).toMatchObject({ colour: { id: "c2" }, size: { key: "5x10" }, thickness: { key: "20" }, finish: { value: "Polish" } });
    expect(result.rows[3].warnings.length).toBe(3); // new size, thickness and finish are flagged
  });

  it("rejects a sheet that is not the request template", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sheet1");
    ws.addRow(["Name", "Phone"]);
    ws.addRow(["x", "y"]);
    const res = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(res.ok).toBe(false);
  });

  it("names the missing columns", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Request Form");
    ws.addRow(["Request Date", "Customer Name", "Salesperson", "Colour Name", "Size", "Quantity"]);
    const res = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.error).toMatch(/Thickness.*Finish Type/);
  });

  it("rejects a file that is not Excel", async () => {
    const res = await parseRequestWorkbook(Buffer.from("hello"));
    expect(res.ok).toBe(false);
  });
});

describe("colour master parser", () => {
  it("reads the PACIFIC paired-column layout and the status sheet", async () => {
    const wb = new ExcelJS.Workbook();
    const a = wb.addWorksheet("Sheet5");
    a.addRow([null, "COLOR CODES - PACIFIC", "COLOR CODES - PACIFIC", "COLOR CODES - PACIFIC", "COLOR CODES - PACIFIC"]);
    a.addRow([null, "Aurora", "Aurora", "Nebula", "Nebula"]);
    a.addRow([null, 1001, "Echo White", 3001, "Alabaster"]);
    a.addRow([null, 1002, "Lagoon / Cielo", 3002, "on"]);
    const b = wb.addWorksheet("Discontinued");
    b.addRow([null, "SERIES", "COLOR", "CON/DIS"]);
    b.addRow([null, "Aurora", "Echo White", "CON"]);
    b.addRow([null, "Aurora", "Lagoon (Cielo)", "DIS"]);
    b.addRow([null, "Aurora", "Super White", "CON"]);
    b.addRow([null, "Nebula", "Alabster", "CON"]);
    const res = await parseColourMaster(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const byName = Object.fromEntries(res.rows.map((r) => [r.name, r]));
    expect(byName["Echo White"]).toMatchObject({ series: "Aurora", code: "1001", status: "ACTIVE" });
    expect(byName["Lagoon / Cielo"]).toMatchObject({ code: "1002", status: "DISCONTINUED" }); // matched through the alternative name
    expect(byName["Super White"]).toMatchObject({ code: null, status: "ACTIVE" }); // colour without a code
    expect(byName["on"].warnings[0]).toMatch(/very short/);
    expect(byName["Alabster"].warnings[0]).toMatch(/Looks like "Alabaster"/);
    expect(res.rows).toHaveLength(6); // 4 coded + Super White + Alabster (kept, but flagged)
  });
});

describe("stock template", () => {
  it("starts with Series Name, then Colour Name; the colour must belong to the series given", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildStockTemplate({ colours, ...lists })) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(STOCK_SHEET_NAME)!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(["Series Name", "Colour Name", "Size (inches)", "Thickness", "Finish Type", "Quantity", "Remarks"]);
    expect(ws.getCell("A2").dataValidation).toMatchObject({ type: "list" });
    expect(ws.getCell("B2").dataValidation).toMatchObject({ type: "list" });
    expect(ws.getCell("F2").dataValidation).toMatchObject({ type: "whole" });
    expect([2, 3].map((r) => wb.getWorksheet("Lists")!.getCell(r, 4).value)).toEqual(["Aurora", "Nebula"]);

    const filled: (string | number)[][] = [
      ["Aurora", "Echo White | Aurora | 1001", "5x10", "20mm", "Polish", 10, ""],
      ["Nebula", "Alabaster", "8x12", "20mm", "Polish", 4, "plain name: the series column narrows it"],
      ["Nebula", "Echo White | Aurora | 1001", "5x10", "20mm", "Honed", 2, "series and colour disagree"],
      ["Nebula", "Echo White", "5x10", "8mm", "Polish", 3, "not in that series"],
      ["", "Super White", "5x10", "20mm", "Polish", 1, "no series: the colour alone decides"],
    ];
    filled.forEach((r, i) => r.forEach((v, c) => (ws.getCell(2 + i, 1 + c).value = v)));
    const parsed = await parseStockWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows.map((r) => r.seriesText)).toEqual(["Aurora", "Nebula", "Nebula", "Nebula", undefined]);

    const res = validateStockRows(parsed.rows, { matcher: new ColourMatcher(colours), knownSpecs: new Set() });
    expect(res.map((r) => r.values?.colour.id ?? null)).toEqual(["c1", "c2", null, null, "c3"]);
    expect(res[2].errors).toEqual([{ field: "colour", message: '"Echo White" is in series Aurora, not Nebula' }]);
    expect(res[2].suggestions.map((c) => c.id)).toEqual(["c1"]);
    expect(res[3].errors[0]).toMatchObject({ field: "colour", message: 'Colour "Echo White" was not found in series "Nebula"' });
  });
});

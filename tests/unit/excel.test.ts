// Round trip: the Request Form the ERP hands out → filled like a salesperson
// would → read back by the upload parser. Plus the forms handed out before the
// redesign (version 2, a saved copy in tests/fixtures) and the plain-table
// layout of older forms, which the parser still reads.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { ColourMatcher, type ColourRef } from "@/lib/domain/colours";
import { validateRequestRows, type SpecRef } from "@/lib/domain/request-rows";
import { cellText } from "@/lib/excel/cells";
import { parseColourMaster } from "@/lib/excel/master-parser";
import { FORM, headerKey, LINE_COLUMNS, TEMPLATE_MARKER } from "@/lib/excel/request-layout";
import { normKey } from "@/lib/domain/normalize";
import { parseRequestWorkbook } from "@/lib/excel/request-parser";
import { buildRequestTemplate, REQUEST_SHEET_NAME } from "@/lib/excel/request-template";
import { validateStockRows } from "@/lib/domain/stock-rows";
import { buildStockTemplate, parseStockWorkbook, STOCK_SHEET_NAME } from "@/lib/excel/stock-excel";
import { fillRequestForm, fillV2Form, fillV30Form, flatRequestSheet, type FilledLine } from "../helpers/request-form";

const colours: ColourRef[] = [
  { id: "c1", name: "Echo White", code: "1001", seriesName: "Aurora" },
  { id: "c2", name: "Alabaster", code: "3001", seriesName: "Nebula" },
  { id: "c3", name: "Super White", code: null, seriesName: "Aurora" },
];
const lists = { sizes: ["5×10", "8×12", "7×3.5", "10×10"], thicknesses: ["20mm", "8mm"], finishes: ["Polish", "Leather", "Honed", "Suede"] };
const specs: SpecRef[] = [
  ...lists.sizes.map((v) => ({ kind: "SIZE" as const, value: v, valueKey: v.replace("×", "x") })),
  { kind: "THICKNESS", value: "20mm", valueKey: "20" },
  { kind: "THICKNESS", value: "8mm", valueKey: "8" },
  ...lists.finishes.map((v) => ({ kind: "FINISH" as const, value: v, valueKey: v.toLowerCase() })),
];
const validate = (rows: Parameters<typeof validateRequestRows>[0]) => validateRequestRows(rows, new Set(), { matcher: new ColourMatcher(colours), specs });
const DEC5 = new Date(Date.UTC(2026, 11, 5));

/** 25 lines as a salesperson might fill them, with one empty row left in between. */
function twentyFiveLines(): (FilledLine | null)[] {
  const out: (FilledLine | null)[] = [];
  for (let i = 0; i < 12; i++) out.push(["Aurora", "Echo White | Aurora | 1001", lists.sizes[i % 4], lists.thicknesses[Math.floor(i / 4) % 2], lists.finishes[Math.floor(i / 8)], i + 1]);
  out.push(null);
  for (let k = 0; k < 8; k++) out.push(["Aurora", "Super White | Aurora", lists.sizes[k % 4], lists.thicknesses[Math.floor(k / 4)], "Polish", 13 + k]);
  out.push(["Nebula", "Alabaster | Nebula | 3001", "5×10", "20mm", "Polish", 3, "for the showroom"]);
  out.push(["Nebula", "3001", "8x12", "20mm", "Polish", 2]); // code typed
  out.push(["Nebula", "Alabaster", "10x10", "2cm", "polished", 1]); // plain name, other spellings
  out.push([null, "Alabaster", "7x3.5", "20mm", "Polish", 4]); // no series
  out.push(["Nebula", "Alabaster | Nebula | 3001", "12x24", "15mm", "Matt", 1000, "new size, thickness and finish"]);
  return out;
}

describe("Request Form (Excel)", () => {
  it("is a form like the web one: A. Request Details (captions above their boxes), then B. a lines table with dropdowns, checks and protection", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildRequestTemplate({ colours, ...lists })) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Request Form", "Instructions", "Colour List", "Lists"]);
    expect(wb.getWorksheet("Lists")!.state).toBe("veryHidden");
    expect(wb.keywords).toBe(TEMPLATE_MARKER);

    const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    expect(cellText(ws.getCell("B2").value)).toBe("Sample Request Form");
    // The title and the line under it run the full width (no document box beside them).
    expect(["J2", "J3", "J4"].map((a) => ws.getCell(a).master.address)).toEqual(["B2", "B2", "B4"]);
    expect(cellText(ws.getCell("B6").value)).toBe("A. REQUEST DETAILS");
    // Date · Customer · Requested By · Request Remarks side by side, each caption above its box.
    expect(["B7", "D7", "F7", "H7"].map((a) => cellText(ws.getCell(a).value))).toEqual(["Date of Request *", "Customer Name *", "Requested By *", "Request Remarks"]);
    expect(["B8", "D8", "F8", "H8"].map((a) => ws.getCell(a).isMerged)).toEqual([true, true, true, true]);
    expect(cellText(ws.getCell("B11").value)).toBe("B. COLOUR NAMES & SPECIFICATIONS");
    // Above each heading, how the column is filled.
    expect((ws.getRow(FORM.guide).values as unknown[]).slice(2)).toEqual(["AUTO", "AUTO", "SELECT  ▼", "AUTO", "SELECT  ▼", "SELECT  ▼", "SELECT  ▼", "NUMBER", "OPTIONAL"]);
    // Required columns carry " *" (and two headings break onto a second line); the parser reads them as the plain headings.
    const headings = LINE_COLUMNS.map((_, i) => cellText(ws.getCell(FORM.header, 2 + i).value));
    expect(headings).toEqual(["S.No", "Series", "Colour Name *", "Colour Code", "Size (inches) *", "Thickness *", "Finish Type *", "Quantity (pcs) *", "Remarks"]);
    expect(headings.map(normKey)).toEqual(LINE_COLUMNS.map((c) => headerKey(c.key)));
    expect(LINE_COLUMNS.map((c) => c.header)).toEqual(["S.No", "Series", "Colour Name", "Colour Code", "Size (inches)", "Thickness", "Finish Type", "Quantity (pcs)", "Remarks"]);
    expect(ws.getCell("B64").value).toBe(50); // 50 numbered line rows, from row 15
    expect(ws.getCell("B65").value).toBeNull();

    expect(ws.getCell("B8").dataValidation).toMatchObject({ type: "date" });
    // The Series fills itself in from the Colour Name; its dropdown stays, for a new colour.
    expect(ws.getCell("C15").dataValidation).toMatchObject({ type: "list", errorStyle: "warning", formulae: ["Lists!$E$2:$E$3"], showInputMessage: true });
    expect((ws.getCell("C15").value as { formula: string }).formula).toBe(
      'IF($D15="","",IFERROR(INDEX(Lists!$M$2:$M$4,MATCH($D15,Lists!$L$2:$L$4,0)),IFERROR(INDEX(Lists!$G$2:$G$4,MATCH($D15,Lists!$J$2:$J$4,0)),IFERROR(INDEX(Lists!$G$2:$G$4,MATCH($D15,Lists!$I$2:$I$4,0)),""))))',
    );
    expect((ws.getCell("C64").value as { formula: string }).formula).toContain("MATCH($D64,Lists!$L$2:$L$4,0)");
    // Colour Name lists every colour A to Z, to be picked first; only when a Series was picked by hand on an empty line, that series' names.
    expect(ws.getCell("D64").dataValidation).toMatchObject({ type: "list", errorStyle: "warning", showInputMessage: true });
    expect(ws.getCell("D64").dataValidation.formulae[0]).toBe(
      'IF(AND($C15<>"",$D15=""),OFFSET(Lists!$H$1,MATCH($C15,Lists!$G$2:$G$4,0),0,COUNTIF(Lists!$G$2:$G$4,$C15),1),Lists!$L$2:$L$4)',
    );
    for (const a of ["F15", "G15", "H15"]) expect(ws.getCell(a).dataValidation).toMatchObject({ type: "list", errorStyle: "warning" });
    expect(ws.getCell("I15").dataValidation).toMatchObject({ type: "whole" });
    // The Colour Code looks itself up from the colour picked (by its full label, by Series + name, or a code typed).
    expect((ws.getCell("E15").value as { formula: string }).formula).toBe(
      'IF($D15="","",IFERROR(INDEX(Lists!$I$2:$I$4,MATCH($D15,Lists!$J$2:$J$4,0))&"",IFERROR(INDEX(Lists!$I$2:$I$4,MATCH($C15&"|"&$D15,Lists!$K$2:$K$4,0))&"",IFERROR(INDEX(Lists!$I$2:$I$4,MATCH($D15,Lists!$I$2:$I$4,0))&"",""))))',
    );

    // Protected (no password): only the white boxes can be typed in; rows can be inserted for more lines.
    expect((ws as unknown as { sheetProtection: unknown }).sheetProtection).toMatchObject({ sheet: true, insertRows: true });
    for (const a of ["B8", "D8", "F8", "H8", "C15", "D15", "J64"]) expect(ws.getCell(a).protection).toMatchObject({ locked: false });
    for (const a of ["B7", "B15", "E15", "C14", "J2"]) expect(ws.getCell(a).protection?.locked).not.toBe(false);

    // On screen: frozen below the table heading, no gridlines or row and column headings. In print: A4 landscape, one page wide, the heading on every page.
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: FORM.header, showGridLines: false, showRowColHeaders: false });
    expect(ws.pageSetup).toMatchObject({ paperSize: 9, orientation: "landscape", fitToWidth: 1, fitToHeight: 2, printTitlesRow: "13:14", printArea: "A1:K64" });

    // Each series is one block in the hidden list, so the dependent dropdown can pick it out.
    const hidden = wb.getWorksheet("Lists")!;
    const col = (c: string) => [2, 3, 4].map((r) => hidden.getCell(`${c}${r}`).value ?? null);
    expect([2, 3].map((r) => hidden.getCell(`E${r}`).value)).toEqual(["Aurora", "Nebula"]);
    expect(col("G")).toEqual(["Aurora", "Aurora", "Nebula"]);
    expect(col("H")).toEqual(["Echo White", "Super White", "Alabaster"]); // same order as the app's colour lists: without a code last
    expect(col("I")).toEqual(["1001", null, "3001"]); // a colour without a code has an empty code
    expect(col("J")).toEqual(["Echo White | Aurora | 1001", "Super White | Aurora", "Alabaster | Nebula | 3001"]);
    // The Colour Name dropdown, A to Z, and the series each entry fills in.
    expect(col("L")).toEqual(["Alabaster", "Echo White", "Super White"]);
    expect(col("M")).toEqual(["Nebula", "Aurora", "Aurora"]);
    expect(hidden.getCell("Z1").value).toBe(TEMPLATE_MARKER);

    const list = wb.getWorksheet("Colour List")!;
    expect(list.getRow(7).values).toEqual([undefined, undefined, "S.No", "Series", "Colour Code", "Colour Name", "Status"]);
    expect(["C9", "D9", "E9", "F9"].map((a) => list.getCell(a).value)).toEqual(["Aurora", "—", "Super White", "Active"]);
    expect(list.views[0]).toMatchObject({ state: "frozen", ySplit: 7 });
  });

  it("round-trips 25 lines: every line is read back with the request details", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: DEC5,
      customerName: "Acme Kitchens",
      salesperson: "Ravi Kumar",
      remarks: "Deliver to the site office; urgent",
      lines: twentyFiveLines(),
    });
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed).toMatchObject({ layout: "form", headerRow: FORM.header, blankRowsSkipped: 1, extraColumns: [] });
    const first = FORM.firstLine;
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([...Array.from({ length: 12 }, (_, i) => first + i), ...Array.from({ length: 13 }, (_, i) => first + 13 + i)]);
    for (const r of parsed.rows) {
      expect(r).toMatchObject({ requestDate: "2026-12-05", customerName: "Acme Kitchens", salesperson: "Ravi Kumar", requestRemarks: "Deliver to the site office; urgent" });
    }
    expect(parsed.rows[0]).toMatchObject({ seriesText: "Aurora", colourText: "Echo White | Aurora | 1001", size: "5×10", thickness: "20mm", finish: "Polish", quantity: "1", remarks: "" });
    expect(parsed.rows[20]).toMatchObject({ seriesText: "Nebula", colourText: "Alabaster | Nebula | 3001", quantity: "3", remarks: "for the showroom" });

    const result = validate(parsed.rows);
    expect(result.summary).toMatchObject({ totalRows: 25, validRows: 25, errorRows: 0, requestCount: 1, colourCount: 3 });
    expect(result.groups[0]).toMatchObject({ requestDate: "2026-12-05", customerName: "Acme Kitchens", remarks: "Deliver to the site office; urgent", totalQty: 1220, validLines: 25 });
    expect(result.rows.map((r) => r.values!.colour.id)).toEqual([...Array(12).fill("c1"), ...Array(8).fill("c3"), ...Array(5).fill("c2")]);
    expect(result.rows[22].values).toMatchObject({ size: { key: "10x10" }, thickness: { key: "20" }, finish: { value: "Polish" } });
    expect(result.rows[24].warnings.length).toBe(3); // new size, thickness and finish are flagged
  });

  it("flags a colour that isn't in the Series picked on its row", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: DEC5,
      customerName: "Acme",
      salesperson: "Ravi",
      lines: [["Nebula", "Echo White | Aurora | 1001", "5×10", "20mm", "Polish", 1]],
    });
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    const [row] = validate(parsed.rows).rows;
    expect(row.errors).toEqual([{ field: "colour", message: '"Echo White" is in series Aurora, not Nebula' }]);
    expect(row.colourSuggestions.map((c) => c.id)).toEqual(["c1"]);
  });

  it("a request entered in the app is written into the same form and reads back the same", async () => {
    const buf = await buildRequestTemplate({
      colours,
      ...lists,
      request: {
        requestDate: "2026-12-05",
        customerName: "Stone Co",
        salesperson: "Meera",
        remarks: "Two colours",
        lines: [
          { series: "Aurora", colour: "Echo White | Aurora | 1001", size: "5×10", thickness: "20mm", finish: "Polish", quantity: 4, remarks: "urgent" },
          { series: "Nebula", colour: "Alabaster | Nebula | 3001", size: "8×12", thickness: "8mm", finish: "Leather", quantity: 2, remarks: null },
        ],
      },
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    expect((ws.getCell("G11").value as { result: string }).result).toBe("Lines entered: 2      Total quantity: 6 pcs");
    expect(["E15", "E16", "E17"].map((a) => (ws.getCell(a).value as { result?: string }).result ?? "")).toEqual(["1001", "3001", ""]);
    expect(["B8", "D8", "F8", "H8"].map((a) => cellText(ws.getCell(a).value))).toEqual(["2026-12-05", "Stone Co", "Meera", "Two colours"]);
    const parsed = await parseRequestWorkbook(buf);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows).toHaveLength(2);
    // Each colour is written as the dropdown lists it; its Series and Code come from the form's formulas.
    expect(parsed.rows[0]).toMatchObject({ rowNumber: FORM.firstLine, requestDate: "2026-12-05", customerName: "Stone Co", salesperson: "Meera", requestRemarks: "Two colours", seriesText: "Aurora", colourText: "Echo White", codeText: "1001", quantity: "4", remarks: "urgent" });
    expect(parsed.rows[1]).toMatchObject({ rowNumber: FORM.firstLine + 1, seriesText: "Nebula", colourText: "Alabaster", codeText: "3001", size: "8×12", thickness: "8mm", finish: "Leather", quantity: "2", remarks: "" });
    expect((ws.getCell("C15").value as { formula?: string }).formula).toBeDefined(); // still the formula, not a typed value
    expect(validate(parsed.rows).summary).toMatchObject({ validRows: 2, requestCount: 1 });
  });

  it("fills the Series in from the Colour Name: a name used in two series is listed once for each, and every way of filling reads back", async () => {
    const twin: ColourRef[] = [...colours, { id: "c4", name: "Echo White", code: "3002", seriesName: "Nebula" }];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildRequestTemplate({ colours: twin, ...lists })) as unknown as ArrayBuffer);
    const hidden = wb.getWorksheet("Lists")!;
    // The dropdown entries (A to Z) and the series each one fills in.
    expect([2, 3, 4, 5].map((r) => [hidden.getCell(`L${r}`).value, hidden.getCell(`M${r}`).value])).toEqual([
      ["Alabaster", "Nebula"],
      ["Echo White | Aurora | 1001", "Aurora"],
      ["Echo White | Nebula | 3002", "Nebula"],
      ["Super White", "Aurora"],
    ]);

    // Filled as Excel saves it: the Colour Name picked, and the Series / Code its formulas worked out
    // (null = a file whose formulas were never calculated). A Series picked by hand replaces the formula.
    const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    const lines: [colour: string, series: string | null, code: string | null, seriesByHand?: boolean][] = [
      ["Echo White | Nebula | 3002", "Nebula", "3002"],
      ["Echo White | Aurora | 1001", "Aurora", "1001"],
      ["Super White", "Aurora", ""],
      ["Alabaster", null, null],
      ["Echo White | Nebula | 3002", null, null],
      ["Echo White", "Nebula", "3002", true], // the name typed, its series picked by hand
      ["Echo White", "", ""], // the name typed, no series: in two series, so it cannot be told
    ];
    lines.forEach(([colour, series, code, byHand], i) => {
      const r = FORM.firstLine + i;
      const formulaOf = (a: string) => (ws.getCell(a).value as { formula: string }).formula;
      ws.getCell(`D${r}`).value = colour;
      ws.getCell(`C${r}`).value = byHand ? series : series === null ? { formula: formulaOf(`C${r}`) } : { formula: formulaOf(`C${r}`), result: series };
      if (code !== null) ws.getCell(`E${r}`).value = { formula: formulaOf(`E${r}`), result: code };
      ["5×10", "20mm", "Polish", 1].forEach((v, k) => (ws.getCell(r, 6 + k).value = v));
    });
    ws.getCell("B8").value = DEC5;
    ws.getCell("D8").value = "Acme";
    ws.getCell("F8").value = "Ravi";

    const parsed = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows.map((r) => r.seriesText ?? null)).toEqual(["Nebula", "Aurora", "Aurora", null, null, "Nebula", null]);
    const result = validateRequestRows(parsed.rows, new Set(), { matcher: new ColourMatcher(twin), specs });
    expect(result.rows.map((r) => r.colour?.id ?? null)).toEqual(["c4", "c1", "c3", "c2", "c4", "c4", null]);
    expect(result.rows[6].errors).toEqual([expect.objectContaining({ field: "colour", message: expect.stringContaining("more than one series (Aurora, Nebula)") })]);
  });

  it("reads the value under each label: a customer called 'Client' is not mistaken for a label", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: "05-12-2026",
      customerName: "Client",
      salesperson: "Customer",
      lines: [["Aurora", "1001", "5×10", "20mm", "Polish", 2]],
    });
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows[0]).toMatchObject({ requestDate: "05-12-2026", customerName: "Client", salesperson: "Customer" });
    expect(parsed.rows[0].requestRemarks).toBeUndefined();
  });

  it("a blank form has no rows, and empty request details become row errors the In-charge can correct", async () => {
    const blank = await buildRequestTemplate({ colours, ...lists });
    const parsed = await parseRequestWorkbook(blank);
    expect(parsed).toMatchObject({ ok: true, rows: [] });

    const noDetails = await parseRequestWorkbook(await fillRequestForm(blank, { lines: [["Aurora", "1001", "5×10", "20mm", "Polish", 2]] }));
    if (!noDetails.ok) throw new Error(noDetails.error);
    const [row] = validate(noDetails.rows).rows;
    expect(row.errors.map((e) => e.field)).toEqual(["requestDate", "customerName", "salesperson"]);
  });

  it("Series first, then the colour name: the Colour Code Excel looks up is read with it, and a wrong one is flagged", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: DEC5,
      customerName: "Acme",
      salesperson: "Ravi",
      lines: [
        ["Aurora", "Echo White", "5×10", "20mm", "Polish", 2],
        ["Aurora", "Super White", "5×10", "20mm", "Polish", 1], // no code
        ["Nebula", "Alabaster", "5×10", "20mm", "Polish", 1],
      ],
    });
    // What Excel computes in the Colour Code column when the file is saved.
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(filled as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    const setCode = (row: number, code: string) => (ws.getCell(`E${row}`).value = { formula: (ws.getCell(`E${row}`).value as { formula: string }).formula, result: code });
    setCode(FORM.firstLine, "1001");
    setCode(FORM.firstLine + 1, "");
    setCode(FORM.firstLine + 2, "1001"); // stale or wrong: Alabaster's code is 3001
    const parsed = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows.map((r) => [r.seriesText, r.colourText, r.codeText])).toEqual([
      ["Aurora", "Echo White", "1001"],
      ["Aurora", "Super White", undefined],
      ["Nebula", "Alabaster", "1001"],
    ]);
    const result = validate(parsed.rows);
    expect(result.rows.slice(0, 2).map((r) => r.values?.colour.id)).toEqual(["c1", "c3"]);
    expect(result.rows[2].errors.map((e) => e.field)).toEqual(["colour"]);
  });

  it("reads forms handed out before the redesign (version 2: values to the right of the labels, table in column A)", async () => {
    const v2 = readFileSync("tests/fixtures/request-form-v2.xlsx");
    const filled = await fillV2Form(v2, {
      requestDate: DEC5,
      customerName: "Acme Kitchens",
      salesperson: "Ravi Kumar",
      remarks: "Old form",
      lines: [
        ["Aurora", "Echo White | Aurora | 1001", "5×10", "20mm", "Polish", 3, "urgent"],
        null,
        ["Nebula", "Alabaster", "8x12", "20mm", "Polish", 2],
      ],
    });
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed).toMatchObject({ layout: "form", headerRow: 10, blankRowsSkipped: 1, extraColumns: [] });
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([11, 13]);
    for (const r of parsed.rows) expect(r).toMatchObject({ requestDate: "2026-12-05", customerName: "Acme Kitchens", salesperson: "Ravi Kumar", requestRemarks: "Old form" });
    expect(parsed.rows[0]).toMatchObject({ seriesText: "Aurora", colourText: "Echo White | Aurora | 1001", quantity: "3", remarks: "urgent" });
    expect(validate(parsed.rows).summary).toMatchObject({ totalRows: 2, validRows: 2, errorRows: 0, requestCount: 1 });

    // Empty details in an old form are still reported, never filled from a neighbouring cell.
    const noDetails = await parseRequestWorkbook(await fillV2Form(v2, { lines: [["Aurora", "1001", "5×10", "20mm", "Polish", 2]] }));
    if (!noDetails.ok) throw new Error(noDetails.error);
    expect(noDetails.rows[0]).toMatchObject({ requestDate: "", customerName: "", salesperson: "" });
    expect(noDetails.rows[0].requestRemarks).toBeUndefined();
  });

  it("reads forms handed out in the first version 3 design (3.0: details on two rows, lines from row 17)", async () => {
    const v30 = readFileSync("tests/fixtures/request-form-v3.0.xlsx");
    const filled = await fillV30Form(v30, {
      requestDate: DEC5,
      customerName: "Acme Kitchens",
      salesperson: "Ravi Kumar",
      remarks: "Form from last week",
      lines: [["Aurora", "Echo White", "5×10", "20mm", "Polish", 3, "urgent"], null, ["Nebula", "Alabaster | Nebula | 3001", "8x12", "20mm", "Polish", 2]],
    });
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed).toMatchObject({ layout: "form", headerRow: 16, blankRowsSkipped: 1, extraColumns: [] });
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([17, 19]);
    for (const r of parsed.rows) expect(r).toMatchObject({ requestDate: "2026-12-05", customerName: "Acme Kitchens", salesperson: "Ravi Kumar", requestRemarks: "Form from last week" });
    expect(parsed.rows[0]).toMatchObject({ seriesText: "Aurora", colourText: "Echo White", quantity: "3", remarks: "urgent" });
    expect(validate(parsed.rows).summary).toMatchObject({ totalRows: 2, validRows: 2, errorRows: 0, requestCount: 1 });
  });

  it("reads forms from before Requested By was renamed (version 3.1 and older said Salesperson), and plain tables with either heading", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: DEC5,
      customerName: "Acme",
      salesperson: "Ravi",
      remarks: null,
      lines: [["Aurora", "Echo White", "5×10", "20mm", "Polish", 2]],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(filled as unknown as ArrayBuffer);
    const form = wb.getWorksheet(REQUEST_SHEET_NAME)!;
    expect(cellText(form.getCell("F7").value)).toBe("Requested By *");
    form.getCell("F7").value = "Salesperson *"; // the caption on forms handed out before
    const parsed = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows[0]).toMatchObject({ customerName: "Acme", salesperson: "Ravi" });

    for (const heading of ["Requested By", "Salesperson"]) {
      const flat = new ExcelJS.Workbook();
      flat.addWorksheet("Requests").addRows([
        ["Request Date", "Customer Name", heading, "Colour Name", "Size", "Thickness", "Finish Type", "Quantity"],
        ["05-12-2026", "Stone Co", "Meera", "Echo White | Aurora | 1001", "5x10", "20mm", "Polish", 1],
      ]);
      const res = await parseRequestWorkbook(Buffer.from(await flat.xlsx.writeBuffer()));
      if (!res.ok) throw new Error(res.error);
      expect(res.rows[0]).toMatchObject({ customerName: "Stone Co", salesperson: "Meera" });
    }
  });

  it("still recognises the form when the hidden sheet and the file properties are lost (e.g. re-saved by another app)", async () => {
    const filled = await fillRequestForm(await buildRequestTemplate({ colours, ...lists }), {
      requestDate: DEC5,
      customerName: "Acme",
      salesperson: "Ravi",
      remarks: "Re-saved",
      lines: [["Aurora", "Echo White", "5×10", "20mm", "Polish", 2]],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(filled as unknown as ArrayBuffer);
    wb.keywords = "";
    wb.removeWorksheet(wb.getWorksheet("Lists")!.id);
    const parsed = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.rows[0]).toMatchObject({ requestDate: "2026-12-05", customerName: "Acme", salesperson: "Ravi", requestRemarks: "Re-saved" });
  });

  it("still reads a plain table with the details on every row (older forms, several requests in one sheet)", async () => {
    const d = new Date(Date.UTC(2026, 11, 3));
    const filled = await flatRequestSheet([
      [d, "Acme Kitchens", "Ravi", "Echo White | Aurora | 1001", "5×10", "20mm", "Polish", 4, "urgent"],
      [d, "Acme Kitchens", "Ravi", "Echo White | Aurora | 1001", "8×12", "20mm", "Leather", 2, null],
      [d, "Acme Kitchens", "Ravi", "3001", "10x5", "2cm", "polished", 1, null],
      [null, null, null, null, null, null, null, null, null], // blank row in between
      ["04-12-2026", "Stone Co", "Meera", "Super White | Aurora", "12x24", "15mm", "Matt", 6, null],
    ]);
    const parsed = await parseRequestWorkbook(filled);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.layout).toBe("table");
    expect(parsed.rows.map((r) => r.rowNumber)).toEqual([2, 3, 4, 6]);
    expect(parsed.blankRowsSkipped).toBe(1);
    expect(parsed.rows[0]).toMatchObject({ requestDate: "2026-12-03", customerName: "Acme Kitchens", quantity: "4", remarks: "urgent" });

    const result = validate(parsed.rows);
    expect(result.summary).toMatchObject({ totalRows: 4, validRows: 4, errorRows: 0, requestCount: 2 });
    expect(result.rows[2].values).toMatchObject({ colour: { id: "c2" }, size: { key: "5x10" }, thickness: { key: "20" }, finish: { value: "Polish" } });
    expect(result.groups.every((g) => g.remarks === null)).toBe(true);
  });

  it("rejects a sheet that is not the request form", async () => {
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
    if (!res.ok) expect(res.error).toMatch(/Missing column\(s\): Thickness, Finish Type\./);
  });

  it("names the missing request details", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Request Form");
    ws.addRow(["Customer Name", "Acme"]);
    ws.addRow(["Colour Name", "Size", "Thickness", "Finish Type", "Quantity"]);
    const res = await parseRequestWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.error).toMatch(/Missing request detail\(s\): Date of Request, Requested By/);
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

  it("reads the Eclipse block too: E- codes, its heading a few blank rows above them, 'ECLIPSE SERIES' as Eclipse", async () => {
    const wb = new ExcelJS.Workbook();
    const a = wb.addWorksheet("Sheet5");
    a.addRow(["COLOR CODES - PACIFIC", "COLOR CODES - PACIFIC", null, null]);
    a.addRow(["Kosmic", "Kosmic", "ECLIPSE SERIES", "ECLIPSE SERIES"]);
    a.addRow([5001, "Aspen Aura", null, null]);
    a.addRow([5002, "Astral Mist", null, null]);
    a.addRow([5003, "Bianco Cristallo", "E-5001", "Taj Vein"]);
    a.addRow([5004, "Cappuccino", "E-5002", "Mintara"]);
    a.addRow([null, null, "E-5003", null]); // a code with no colour yet: skipped
    a.addRow([null, null, "E-5004", "Lumina Cristal"]);
    const res = await parseColourMaster(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows.map((r) => `${r.series}|${r.code}|${r.name}`)).toEqual([
      "Kosmic|5001|Aspen Aura", "Kosmic|5002|Astral Mist", "Kosmic|5003|Bianco Cristallo", "Kosmic|5004|Cappuccino",
      "Eclipse|E-5001|Taj Vein", "Eclipse|E-5002|Mintara", "Eclipse|E-5004|Lumina Cristal",
    ]);
    expect(res.rows.every((r) => r.warnings.length === 0)).toBe(true);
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

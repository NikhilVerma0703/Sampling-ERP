// The Sampling Request Form as an Excel workbook: the standard format
// salespersons fill, save and email to the Sampling In-charge, who uploads it
// on the Request Upload screen. The layout comes from request-layout.ts, which
// the upload parser reads with as well.
//
// Sheets:
//   "Request Form"  A. request details (once) · B. one row per colour/specification
//   "Instructions"  how to fill it
//   "Colour List"   the colour master for reference (Series → Code → Name)
//   "Lists"         very hidden: the options behind the dropdowns
//
// Dropdowns use the "warning" error style, so a value that isn't in the list (a
// new size, a new colour) can still be typed: Excel asks, the salesperson clicks
// Yes, and the upload screen flags it for the In-charge to check. The form sheet
// is protected without a password so its labels and headings stay intact; only
// the white input cells can be typed in.

import ExcelJS from "exceljs";
import { colourLabel, type ColourRef } from "@/lib/domain/colours";
import { MAX_LINE_QTY } from "@/lib/domain/constants";
import { formatDay, isoToDbDate, todayIso } from "@/lib/domain/dates";
import { colOf, DETAIL_FIELDS, FORM, FORM_LINE_ROWS, LINE_COLUMNS, REQUEST_SHEET_NAME, TEMPLATE_MARKER } from "./request-layout";

export { REQUEST_SHEET_NAME, TEMPLATE_MARKER } from "./request-layout";

export type FormLine = {
  series: string;
  colour: string;
  size: string;
  thickness: string;
  finish: string;
  quantity: number | null;
  remarks?: string | null;
};

export type FormRequest = {
  requestDate: string | null;
  customerName: string;
  salesperson: string;
  remarks?: string | null;
  lines: FormLine[];
};

export type TemplateOptions = {
  colours: ColourRef[];
  sizes: string[];
  thicknesses: string[];
  finishes: string[];
  /** A request entered in the app, written into the form. */
  request?: FormRequest;
  /** Line rows to provide (default 300; always room for the request's lines plus 20). */
  lineRows?: number;
  /** ISO date printed as "colour list as of" (default today). */
  generatedOn?: string;
};

// ── Look ──
const BRAND = "FF0F4C5C";
const BRAND_DARK = "FF0B3A47";
const TINT = "FFEEF5F7";
const INK = "FF1F2937";
const MUTED = "FF6B7280";
const WHITE = "FFFFFFFF";
const RED = "FFB91C1C";
const LABEL_FILL = "FFF1F5F7";
const SNO_FILL = "FFF5F7F9";
const GRID = "FFD5DCE1";
const INPUT_EDGE = "FFB4C2CB";

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const box = (argb: string): Partial<ExcelJS.Borders> => {
  const s = { style: "thin" as const, color: { argb } };
  return { top: s, left: s, bottom: s, right: s };
};

export async function buildRequestTemplate(opts: TemplateOptions): Promise<Buffer> {
  const today = opts.generatedOn ?? todayIso();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  wb.title = "Sampling Request Form";
  wb.subject = "Sample request to the Sampling In-charge";
  wb.keywords = TEMPLATE_MARKER;
  wb.created = new Date();
  // The two summary formulas are recalculated when the file opens.
  wb.calcProperties.fullCalcOnLoad = true;

  const lines = opts.request?.lines ?? [];
  const lineRows = Math.max(opts.lineRows ?? FORM_LINE_ROWS, lines.length + 20);
  const lastRow = FORM.firstLine + lineRows - 1;

  const form = wb.addWorksheet(REQUEST_SHEET_NAME, {
    views: [{ state: "frozen", ySplit: FORM.header, xSplit: 0, topLeftCell: `A${FORM.firstLine}`, activeCell: "C5", showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      printTitlesRow: `${FORM.header}:${FORM.header}`,
      printArea: `A1:H${lastRow}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: "&L&8Sampling Request Form&R&8Page &P of &N" },
  });
  const help = wb.addWorksheet("Instructions", { views: [{ showGridLines: false }] });
  const colourSheet = wb.addWorksheet("Colour List", { views: [{ state: "frozen", ySplit: 1 }] });
  const lists = wb.addWorksheet("Lists", { state: "veryHidden" });

  // ── Hidden option lists. Colours are grouped by series so each series is one block (for the dependent dropdown). ──
  const colours = groupBySeries(opts.colours);
  const seriesNames = Array.from(new Set(colours.map((c) => c.seriesName)));
  const put = (col: number, title: string, values: string[]) => {
    lists.getCell(1, col).value = title;
    values.forEach((v, i) => (lists.getCell(i + 2, col).value = v));
    return Math.max(2, values.length + 1);
  };
  const sizeEnd = put(1, "Size", opts.sizes);
  const thickEnd = put(2, "Thickness", opts.thicknesses);
  const finishEnd = put(3, "Finish", opts.finishes);
  const seriesEnd = put(5, "Series", seriesNames);
  const colourEnd = put(7, "Colour series", colours.map((c) => c.seriesName));
  put(8, "Colour", colours.map((c) => colourLabel(c)));
  lists.getCell("Z1").value = TEMPLATE_MARKER;

  buildForm(form, { today, request: opts.request, lastRow, ends: { sizeEnd, thickEnd, finishEnd, seriesEnd, colourEnd } });
  buildInstructions(help, today);
  buildColourList(colourSheet, colours);

  await form.protect("", { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true });
  await help.protect("", { selectLockedCells: true, selectUnlockedCells: true });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function buildForm(
  ws: ExcelJS.Worksheet,
  o: { today: string; request?: FormRequest; lastRow: number; ends: Record<"sizeEnd" | "thickEnd" | "finishEnd" | "seriesEnd" | "colourEnd", number> },
) {
  const req = o.request;
  const ncol = LINE_COLUMNS.length;
  LINE_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  // Title band
  ws.mergeCells(FORM.title, 1, FORM.title, 6);
  Object.assign(ws.getCell(FORM.title, 1), {
    value: "SAMPLING REQUEST FORM",
    font: { bold: true, size: 16, color: { argb: WHITE } },
    fill: solid(BRAND),
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.mergeCells(FORM.title, 7, FORM.title, ncol);
  Object.assign(ws.getCell(FORM.title, 7), {
    value: `Colour list as of ${formatDay(o.today)}`,
    font: { size: 9, color: { argb: "FFD3E4E9" } },
    fill: solid(BRAND),
    alignment: { vertical: "middle", horizontal: "right", indent: 1 },
  });
  ws.getRow(FORM.title).height = 30;

  ws.mergeCells(FORM.subtitle, 1, FORM.subtitle, ncol);
  Object.assign(ws.getCell(FORM.subtitle, 1), {
    value: "Fill in the white boxes  ·  One row per colour and specification  ·  Save as .xlsx and email this file to the Sampling In-charge  ·  Help: Instructions sheet",
    font: { size: 9.5, color: { argb: BRAND_DARK } },
    fill: solid(TINT),
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.getRow(FORM.subtitle).height = 20;
  ws.getRow(FORM.subtitle + 1).height = 6;

  // ── A. Request details ──
  heading(ws, FORM.detailsHeading, "A.  REQUEST DETAILS");
  label(ws, FORM.dateRow, 1, 2, DETAIL_FIELDS.requestDate);
  const date = input(ws, FORM.dateRow, 3, 3, req?.requestDate ? isoToDbDate(req.requestDate) : null);
  date.numFmt = "dd-mmm-yyyy";
  date.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  date.dataValidation = {
    type: "date",
    operator: "between",
    allowBlank: true,
    formulae: [new Date(Date.UTC(2020, 0, 1)), new Date(Date.UTC(2100, 0, 1))],
    showInputMessage: true,
    promptTitle: "Request Date",
    prompt: "The date of the request, e.g. 05-Dec-2026",
    showErrorMessage: true,
    errorTitle: "Request Date",
    error: "Enter a date, e.g. 05-Dec-2026",
  };
  label(ws, FORM.dateRow, 4, 5, DETAIL_FIELDS.salesperson);
  textInput(ws, FORM.dateRow, 6, ncol, req?.salesperson, 120, "Salesperson", "Your name, written the same way every time");
  ws.getRow(FORM.dateRow).height = 22;

  label(ws, FORM.customerRow, 1, 2, DETAIL_FIELDS.customerName);
  textInput(ws, FORM.customerRow, 3, 3, req?.customerName, 200, "Customer Name", "Customer or project name");
  // Running summary, so the salesperson can check the form before sending it.
  ws.mergeCells(FORM.customerRow, 4, FORM.customerRow, 5);
  Object.assign(ws.getCell(FORM.customerRow, 4), {
    value: "Entered so far",
    font: { size: 10, color: { argb: MUTED } },
    fill: solid(LABEL_FILL),
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.mergeCells(FORM.customerRow, 6, FORM.customerRow, ncol);
  const c = colOf("colour"), q = colOf("quantity");
  const colRange = (col: number) => `${letter(col)}${FORM.firstLine}:${letter(col)}${o.lastRow}`;
  const n = (req?.lines ?? []).filter((l) => l.colour).length;
  const total = (req?.lines ?? []).reduce((s, l) => s + (l.quantity ?? 0), 0);
  Object.assign(ws.getCell(FORM.customerRow, 6), {
    value: {
      formula: `COUNTA(${colRange(c)})&IF(COUNTA(${colRange(c)})=1," line"," lines")&"  ·  "&TEXT(SUM(${colRange(q)}),"#,##0")&" pcs"`,
      result: `${n} ${n === 1 ? "line" : "lines"}  ·  ${total.toLocaleString("en-US")} pcs`,
    },
    font: { bold: true, size: 10, color: { argb: BRAND } },
    fill: solid(LABEL_FILL),
    alignment: { vertical: "middle", indent: 1 },
  });
  for (let col = 4; col <= ncol; col++) ws.getCell(FORM.customerRow, col).border = box(GRID);
  ws.getRow(FORM.customerRow).height = 22;

  label(ws, FORM.remarksRow, 1, 2, DETAIL_FIELDS.requestRemarks);
  const remarks = textInput(ws, FORM.remarksRow, 3, ncol, req?.remarks, 1000, "Request Remarks", "Optional: anything about the request as a whole (deadline, site, delivery)");
  remarks.alignment = { vertical: "top", wrapText: true, indent: 1 };
  ws.getRow(FORM.remarksRow).height = 36;
  ws.getRow(FORM.remarksRow + 1).height = 10;

  // ── B. Lines ──
  heading(ws, FORM.linesHeading, "B.  COLOUR & SPECIFICATION LINES", 3);
  ws.mergeCells(FORM.linesHeading, 4, FORM.linesHeading, ncol);
  Object.assign(ws.getCell(FORM.linesHeading, 4), {
    value: "Pick the Series first: the Colour Name list then shows that series.  Same colour in another size or finish = another row.",
    font: { italic: true, size: 9, color: { argb: MUTED } },
    alignment: { vertical: "bottom", horizontal: "right" },
  });
  for (let col = 1; col <= ncol; col++) ws.getCell(FORM.linesHeading, col).border = { bottom: { style: "medium", color: { argb: BRAND } } };

  const header = ws.getRow(FORM.header);
  LINE_COLUMNS.forEach((col, i) => {
    Object.assign(header.getCell(i + 1), {
      value: col.header,
      font: { bold: true, size: 10, color: { argb: WHITE } },
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center", wrapText: true },
      border: box("FF3B6E7B"),
    });
  });
  header.height = 26;

  const textCols = new Set(["series", "colour", "size", "thickness", "finish", "remarks"]);
  for (let r = FORM.firstLine; r <= o.lastRow; r++) {
    const row = ws.getRow(r);
    row.height = 18;
    const data = req?.lines[r - FORM.firstLine];
    LINE_COLUMNS.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      cell.border = box(GRID);
      if (col.key === "sno") {
        Object.assign(cell, {
          value: r - FORM.firstLine + 1,
          font: { size: 9, color: { argb: MUTED } },
          fill: solid(SNO_FILL),
          alignment: { vertical: "middle", horizontal: "center" },
        });
        return;
      }
      cell.protection = { locked: false };
      cell.font = { size: 10, color: { argb: INK } };
      cell.alignment = { vertical: "middle", horizontal: col.key === "quantity" ? "right" : "left" };
      cell.numFmt = textCols.has(col.key) ? "@" : "#,##0";
      if (data) {
        const v = col.key === "quantity" ? data.quantity : col.key === "remarks" ? data.remarks ?? "" : data[col.key as Exclude<keyof FormLine, "quantity" | "remarks">];
        if (v !== null && v !== "") cell.value = v;
      }
    });
  }

  // Validation per column (one range each; formulas are relative to the first line, as in Excel).
  const first = FORM.firstLine;
  const range = (key: Parameters<typeof colOf>[0]) => `${letter(colOf(key))}${first}:${letter(colOf(key))}${o.lastRow}`;
  const list = (formula: string, title: string, error: string): ExcelJS.DataValidation => ({
    type: "list",
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorStyle: "warning",
    errorTitle: title,
    error,
  });
  const dv = rangeValidations(ws);
  const series = `$${letter(colOf("series"))}${first}`;
  const { sizeEnd, thickEnd, finishEnd, seriesEnd, colourEnd } = o.ends;
  dv.add(range("series"), list(`Lists!$E$2:$E$${seriesEnd}`, "Series", "Not a series in the colour list. Click Yes to keep it (for a new colour), No to pick again."));
  dv.add(
    range("colour"),
    list(
      `IF(${series}="",Lists!$H$2:$H$${colourEnd},OFFSET(Lists!$H$1,MATCH(${series},Lists!$G$2:$G$${colourEnd},0),0,COUNTIF(Lists!$G$2:$G$${colourEnd},${series}),1))`,
      "Colour not in the list",
      "This colour is not in the colour list (or not in the Series picked). Click Yes to keep it as a new colour, No to pick again.",
    ),
  );
  dv.add(range("size"), list(`Lists!$A$2:$A$${sizeEnd}`, "Size", "Not a standard size. Click Yes to keep your own size (e.g. 12x24)."));
  dv.add(range("thickness"), list(`Lists!$B$2:$B$${thickEnd}`, "Thickness", "Not a standard thickness. Click Yes to keep it (e.g. 15mm)."));
  dv.add(range("finish"), list(`Lists!$C$2:$C$${finishEnd}`, "Finish Type", "Not a standard finish. Click Yes to keep it."));
  dv.add(range("quantity"), {
    type: "whole",
    operator: "between",
    allowBlank: true,
    formulae: [1, MAX_LINE_QTY],
    showErrorMessage: true,
    errorTitle: "Quantity",
    error: `Enter a whole number of pieces from 1 to ${MAX_LINE_QTY.toLocaleString("en-IN")}`,
  });
  dv.add(range("remarks"), {
    type: "textLength",
    operator: "lessThanOrEqual",
    allowBlank: true,
    formulae: [500],
    showErrorMessage: true,
    errorTitle: "Remarks",
    error: "Keep line remarks under 500 characters",
  });
}

function buildInstructions(ws: ExcelJS.Worksheet, today: string) {
  ws.getColumn(1).width = 3;
  ws.getColumn(2).width = 20;
  ws.getColumn(3).width = 14;
  ws.getColumn(4).width = 86;
  const wrap: Partial<ExcelJS.Alignment> = { vertical: "top", wrapText: true };
  let r = 1;

  ws.mergeCells(r, 2, r, 4);
  Object.assign(ws.getCell(r, 2), {
    value: "HOW TO FILL THE SAMPLING REQUEST FORM",
    font: { bold: true, size: 14, color: { argb: WHITE } },
    fill: solid(BRAND),
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.getRow(r).height = 28;
  r++;
  ws.mergeCells(r, 2, r, 4);
  Object.assign(ws.getCell(r, 2), {
    value: "The standard format for sending sample requests to the Sampling In-charge. It takes two minutes to read.",
    font: { size: 10, color: { argb: BRAND_DARK } },
    fill: solid(TINT),
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.getRow(r).height = 20;
  r += 2;

  const section = (title: string) => {
    ws.mergeCells(r, 2, r, 4);
    Object.assign(ws.getCell(r, 2), { value: title, font: { bold: true, size: 12, color: { argb: BRAND } } });
    for (let c = 2; c <= 4; c++) ws.getCell(r, c).border = { bottom: { style: "medium", color: { argb: BRAND } } };
    ws.getRow(r).height = 20;
    r++;
  };
  // Merged cells don't grow with wrapped text, so heights are set from the text length.
  const fit = (text: string, chars: number) => Math.max(18, 15 * Math.ceil(text.length / chars) + 3);

  section("Steps");
  const steps = [
    "Open the 'Request Form' sheet. Type only in the white boxes; the grey cells are labels and stay as they are.",
    "A. Request details, once per form: Request Date, Customer Name and your name as Salesperson. Request Remarks are optional, for anything about the request as a whole (deadline, site, delivery).",
    "B. Lines: one row per colour AND specification. Pick the Series first; the Colour Name list then shows only the colours of that series.",
    "Pick Size, Thickness and Finish Type from their lists and enter the Quantity in pieces. The Remarks column is for that line only.",
    "Need the same colour in two sizes or finishes? Use two rows with the same colour. There are 300 rows: fill them from the top, as many as you need.",
    "To remove a line, select its cells from Series to Remarks and press Delete.",
    "Save the file as an Excel Workbook (.xlsx), e.g. 'Request - Customer - date.xlsx', and email it to the Sampling In-charge. One form per request: for another customer, use a fresh copy of the form.",
  ];
  steps.forEach((text, i) => {
    Object.assign(ws.getCell(r, 2), { value: i + 1, font: { bold: true, size: 11, color: { argb: BRAND } }, alignment: { vertical: "top", horizontal: "center" } });
    ws.mergeCells(r, 3, r, 4);
    Object.assign(ws.getCell(r, 3), { value: text, font: { size: 10.5, color: { argb: INK } }, alignment: wrap });
    ws.getRow(r).height = fit(text, 95);
    r++;
  });
  r++;

  section("Fields");
  const fieldRows: [string, string, string][] = [
    [DETAIL_FIELDS.requestDate.label, "Yes", "The date of the request, e.g. 05-Dec-2026."],
    [DETAIL_FIELDS.customerName.label, "Yes", "Customer or project name."],
    [DETAIL_FIELDS.salesperson.label, "Yes", "Your name. Write it the same way every time."],
    [DETAIL_FIELDS.requestRemarks.label, "No", "Notes for the whole request (up to 1000 characters)."],
    ["Series", "Recommended", "The colour series, from the list. It narrows the Colour Name list to that series."],
    ["Colour Name", "Yes", "Pick from the list: Colour Name | Series | Code. You can also type the colour code (e.g. 3044) or the exact colour name."],
    ["Size (inches)", "Yes", "e.g. 5x10. Pick from the list, or type another size."],
    ["Thickness", "Yes", "e.g. 20mm. Pick from the list, or type another thickness."],
    ["Finish Type", "Yes", "e.g. Polish. Pick from the list, or type another finish."],
    ["Quantity (pcs)", "Yes", `Whole number of pieces, 1 to ${MAX_LINE_QTY.toLocaleString("en-IN")}.`],
    ["Remarks", "No", "Notes for that line only (up to 500 characters)."],
  ];
  ["Field", "Required", "What to enter"].forEach((h, i) =>
    Object.assign(ws.getCell(r, 2 + i), { value: h, font: { bold: true, size: 10, color: { argb: WHITE } }, fill: solid(BRAND), alignment: { vertical: "middle", indent: 1 }, border: box("FF3B6E7B") }),
  );
  ws.getRow(r).height = 20;
  r++;
  for (const [field, req, what] of fieldRows) {
    [field, req, what].forEach((v, i) =>
      Object.assign(ws.getCell(r, 2 + i), {
        value: v,
        font: { size: 10, bold: i === 0, color: { argb: i === 1 && v === "Yes" ? RED : INK } },
        alignment: { vertical: "top", wrapText: true, indent: 1 },
        border: box(GRID),
      }),
    );
    ws.getRow(r).height = fit(what, 84);
    r++;
  }
  r++;

  section("A colour, size or finish that isn't in the list");
  const other =
    "Type it in. Excel says the value is not in the list: click Yes to keep it. For a new colour, also fill in the Series. The Sampling In-charge checks every new value before it is added to the ERP.";
  ws.mergeCells(r, 2, r, 4);
  Object.assign(ws.getCell(r, 2), { value: other, font: { size: 10.5, color: { argb: INK } }, alignment: wrap });
  ws.getRow(r).height = fit(other, 115);
  r += 2;

  section("Before you email");
  for (const text of [
    "Request Date, Customer Name and Salesperson are filled in.",
    "Every line has a Colour Name, Size, Thickness, Finish Type and Quantity.",
    "The file is saved as .xlsx (not PDF, not a photo or screenshot).",
  ]) {
    Object.assign(ws.getCell(r, 2), { value: "☐", font: { size: 12, color: { argb: BRAND } }, alignment: { vertical: "top", horizontal: "center" } });
    ws.mergeCells(r, 3, r, 4);
    Object.assign(ws.getCell(r, 3), { value: text, font: { size: 10.5, color: { argb: INK } }, alignment: wrap });
    ws.getRow(r).height = 18;
    r++;
  }
  r++;
  ws.mergeCells(r, 2, r, 4);
  const foot = `Form generated by the Sampling ERP on ${formatDay(today)}, with the colour list and options of that day. If a colour is missing from the list, ask the Sampling In-charge for the latest form.`;
  Object.assign(ws.getCell(r, 2), { value: foot, font: { italic: true, size: 9, color: { argb: MUTED } }, alignment: wrap });
  ws.getRow(r).height = fit(foot, 130);
}

function buildColourList(ws: ExcelJS.Worksheet, colours: ColourRef[]) {
  ws.columns = [
    { header: "Series", key: "series", width: 18 },
    { header: "Colour Code", key: "code", width: 13 },
    { header: "Colour Name", key: "name", width: 34 },
    { header: "Status", key: "status", width: 13 },
    { header: "Pick this in the form (Colour Name)", key: "label", width: 50 },
  ];
  ws.getRow(1).eachCell((cell) => {
    Object.assign(cell, {
      font: { bold: true, size: 10, color: { argb: WHITE } },
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center", wrapText: true },
      border: box("FF3B6E7B"),
    });
  });
  ws.getRow(1).height = 22;
  for (const c of colours) {
    const off = c.status === "DISCONTINUED";
    const row = ws.addRow({ series: c.seriesName, code: c.code ?? "", name: c.name, status: off ? "Discontinued" : "Active", label: colourLabel(c) });
    row.eachCell((cell) => {
      cell.border = box(GRID);
      cell.font = { size: 10, color: { argb: off ? MUTED : INK } };
    });
    if (off) row.getCell(4).font = { size: 10, color: { argb: "FFB45309" } };
  }
  ws.autoFilter = { from: "A1", to: "E1" };
}

// ── helpers ──

function heading(ws: ExcelJS.Worksheet, row: number, text: string, toCol = LINE_COLUMNS.length) {
  ws.mergeCells(row, 1, row, toCol);
  Object.assign(ws.getCell(row, 1), { value: text, font: { bold: true, size: 11, color: { argb: BRAND } }, alignment: { vertical: "bottom" } });
  for (let c = 1; c <= LINE_COLUMNS.length; c++) ws.getCell(row, c).border = { bottom: { style: "medium", color: { argb: BRAND } } };
  ws.getRow(row).height = 20;
}

function label(ws: ExcelJS.Worksheet, row: number, from: number, to: number, f: { label: string; required: boolean }) {
  if (to > from) ws.mergeCells(row, from, row, to);
  const cell = ws.getCell(row, from);
  cell.value = f.required
    ? { richText: [{ text: `${f.label} `, font: { bold: true, size: 10, color: { argb: INK } } }, { text: "*", font: { bold: true, size: 10, color: { argb: RED } } }] }
    : f.label;
  cell.font = { bold: true, size: 10, color: { argb: INK } };
  cell.alignment = { vertical: "middle", indent: 1 };
  for (let c = from; c <= to; c++) {
    ws.getCell(row, c).fill = solid(LABEL_FILL);
    ws.getCell(row, c).border = box(GRID);
  }
}

function input(ws: ExcelJS.Worksheet, row: number, from: number, to: number, value: ExcelJS.CellValue) {
  if (to > from) ws.mergeCells(row, from, row, to);
  for (let c = from; c <= to; c++) {
    const cell = ws.getCell(row, c);
    cell.border = box(INPUT_EDGE);
    cell.protection = { locked: false };
  }
  const cell = ws.getCell(row, from);
  if (value !== null && value !== undefined && value !== "") cell.value = value;
  cell.font = { size: 11, color: { argb: INK } };
  cell.alignment = { vertical: "middle", indent: 1 };
  return cell;
}

function textInput(ws: ExcelJS.Worksheet, row: number, from: number, to: number, value: string | null | undefined, max: number, title: string, prompt: string) {
  const cell = input(ws, row, from, to, value ?? null);
  cell.numFmt = "@";
  cell.dataValidation = {
    type: "textLength",
    operator: "lessThanOrEqual",
    allowBlank: true,
    formulae: [max],
    showInputMessage: true,
    promptTitle: title,
    prompt,
    showErrorMessage: true,
    errorTitle: title,
    error: `Keep it under ${max} characters`,
  };
  return cell;
}

/** Colours with each series in one block (series in first-seen order), then by code and name. */
function groupBySeries(colours: ColourRef[]): ColourRef[] {
  const order = new Map<string, number>();
  for (const c of colours) if (!order.has(c.seriesName)) order.set(c.seriesName, order.size);
  return [...colours].sort(
    (a, b) =>
      order.get(a.seriesName)! - order.get(b.seriesName)! ||
      (a.code ?? "~").localeCompare(b.code ?? "~", undefined, { numeric: true }) ||
      a.name.localeCompare(b.name),
  );
}

/** exceljs writes validations for a whole range (one sqref) but doesn't declare it in its types. */
function rangeValidations(ws: ExcelJS.Worksheet) {
  return (ws as unknown as { dataValidations: { add(range: string, validation: ExcelJS.DataValidation): void } }).dataValidations;
}

function letter(col: number): string {
  let s = "";
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

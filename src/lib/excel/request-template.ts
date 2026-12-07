// The Sampling Request Form as an Excel workbook: the company's standard form
// for sample requests. Salespersons fill it, save it and email it to the
// Sampling In-charge, who uploads it on the Request Upload screen. The layout
// comes from request-layout.ts, which the upload parser reads with as well, and
// follows the web Request Form: A. Request Details (labels above their boxes),
// then B. Colour Names & Specifications (one row per colour + specification).
//
// Sheets:
//   "Request Form"  the form
//   "Instructions"  how to fill it in
//   "Colour List"   the colour master for reference (Series, Code, Name, Status)
//   "Lists"         very hidden: the options behind the dropdowns and lookups
//
// Dropdowns use the "warning" error style, so a value that isn't in the list (a
// new size, a new colour) can still be typed: Excel asks, the salesperson clicks
// Yes, the cell turns amber, and the upload screen flags it for the In-charge.
// The Colour Name list follows the row's Series, and the Colour Code fills in by
// itself. The form sheet is protected without a password so its labels,
// headings and lookups stay intact; only the cream boxes can be typed in.

import ExcelJS from "exceljs";
import { colourLabel, type ColourRef } from "@/lib/domain/colours";
import { MAX_LINE_QTY } from "@/lib/domain/constants";
import { formatDay, isoToDbDate, todayIso } from "@/lib/domain/dates";
import {
  colOf,
  DETAIL_FIELDS,
  DETAIL_SPANS,
  FIRST_COL,
  FORM,
  FORM_LINE_ROWS,
  FORM_VERSION,
  LAST_COL,
  LINE_COLUMNS,
  REQUEST_SHEET_NAME,
  TEMPLATE_MARKER,
  type DetailField,
  type LineColumnKey,
} from "./request-layout";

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
  /** Line rows to provide (default 50; always room for the request's lines plus 20). */
  lineRows?: number;
  /** ISO date printed as "colour list as of" (default today). */
  generatedOn?: string;
};

// ── Look (the web app's colours) ──
const BRAND = "FF0F4C5C";
const BRAND_DARK = "FF0B3A47";
const BRAND_EDGE = "FF3B6E7B";
const TINT = "FFEEF5F7";
const INK = "FF1F2937";
const MUTED = "FF6B7280";
const SOFT = "FF8A94A0";
const WHITE = "FFFFFFFF";
const RED = "FFB91C1C";
const CARD_EDGE = "FFD5DBE0";
const DIVIDER = "FFE3E7EB";
const GRID = "FFD9DFE4";
/** Boxes to type in. */
const INPUT_FILL = "FFFFFBEB";
const INPUT_EDGE = "FFCBD3DA";
/** Cells the form fills in itself. */
const AUTO_FILL = "FFF1F3F5";
/** A line that has data but is missing this required box. */
const MISSING_FILL = "FFFDE2E2";
const MISSING_INK = "FF991B1B";
/** Not in the list: allowed, checked by the In-charge on upload. */
const NOT_LISTED_FILL = "FFFDEBC8";
const NOT_LISTED_INK = "FF92400E";
const BAND = "FFF7F9FA";

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const line = (argb: string, style: ExcelJS.BorderStyle = "thin"): Partial<ExcelJS.Border> => ({ style, color: { argb } });
const box = (argb: string): Partial<ExcelJS.Borders> => ({ top: line(argb), left: line(argb), bottom: line(argb), right: line(argb) });
/** Adds one side to a cell's border without losing the others. */
const edge = (cell: ExcelJS.Cell, side: "top" | "left" | "bottom" | "right", b: Partial<ExcelJS.Border>) => {
  cell.border = { ...(cell.border ?? {}), [side]: b };
};

/** Where each option list lives on the hidden Lists sheet (row 1 is a title; values from row 2). */
const LIST_COL = { size: "A", thickness: "B", finish: "C", series: "E", colourSeries: "G", colourName: "H", colourCode: "I", colourLabel: "J", colourKey: "K" } as const;
type ListName = keyof typeof LIST_COL;

export async function buildRequestTemplate(opts: TemplateOptions): Promise<Buffer> {
  const today = opts.generatedOn ?? todayIso();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  wb.title = "Sampling Request Form";
  wb.subject = "Sample request to the Sampling In-charge";
  wb.keywords = TEMPLATE_MARKER;
  wb.created = new Date();
  // The summary and the Colour Code lookups are recalculated when the file opens.
  wb.calcProperties.fullCalcOnLoad = true;

  const lines = opts.request?.lines ?? [];
  const lineRows = Math.max(opts.lineRows ?? FORM_LINE_ROWS, lines.length + 20);
  const lastRow = FORM.firstLine + lineRows - 1;
  const margin = LAST_COL + 1;

  const form = wb.addWorksheet(REQUEST_SHEET_NAME, {
    properties: { tabColor: { argb: BRAND } },
    views: [{ state: "frozen", ySplit: FORM.header, xSplit: 0, topLeftCell: `A${FORM.firstLine}`, activeCell: `${letter(DETAIL_SPANS.requestDate[0])}${FORM.detailInputs}`, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      // About 34 lines a page (the first page also has the details), shrinking a little rather than leaving a few lines alone on a last page.
      fitToHeight: Math.ceil((lineRows + 16) / 34),
      horizontalCentered: true,
      printTitlesRow: `${FORM.header}:${FORM.header}`,
      printArea: `A1:${letter(margin)}${lastRow + 1}`,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.55, header: 0.25, footer: 0.25 },
    },
    headerFooter: { oddFooter: `&L&8&K6B7280Sampling Request Form · Version ${FORM_VERSION}&R&8&K6B7280Page &P of &N` },
  });
  const help = wb.addWorksheet("Instructions", { properties: { tabColor: { argb: "FF5B8A96" } }, views: [{ showGridLines: false }] });
  const colourSheet = wb.addWorksheet("Colour List", { properties: { tabColor: { argb: "FF9DB8BF" } }, views: [{ state: "frozen", ySplit: 4, showGridLines: false }] });
  const lists = wb.addWorksheet("Lists", { state: "veryHidden" });

  // ── Hidden option lists. Colours are grouped by series so each series is one block (for the dependent dropdown). ──
  const colours = groupBySeries(opts.colours);
  const seriesNames = Array.from(new Set(colours.map((c) => c.seriesName)));
  const ends = {} as Record<ListName, number>;
  const put = (name: ListName, title: string, values: string[]) => {
    const col = LIST_COL[name];
    lists.getCell(`${col}1`).value = title;
    values.forEach((v, i) => {
      if (v !== "") lists.getCell(`${col}${i + 2}`).value = v;
    });
    ends[name] = Math.max(2, values.length + 1);
  };
  put("size", "Size", opts.sizes);
  put("thickness", "Thickness", opts.thicknesses);
  put("finish", "Finish", opts.finishes);
  put("series", "Series", seriesNames);
  put("colourSeries", "Colour series", colours.map((c) => c.seriesName));
  put("colourName", "Colour name", colours.map((c) => c.name));
  put("colourCode", "Colour code", colours.map((c) => c.code ?? ""));
  put("colourLabel", "Colour (any series)", colours.map((c) => colourLabel(c)));
  put("colourKey", "Series|Name", colours.map((c) => `${c.seriesName}|${c.name}`));
  lists.getCell("Z1").value = TEMPLATE_MARKER;
  const ref = (name: ListName) => `Lists!$${LIST_COL[name]}$2:$${LIST_COL[name]}$${ends[name]}`;

  buildForm(form, { today, request: opts.request, lastRow, ref, colours });
  buildInstructions(help, today, lineRows);
  buildColourList(colourSheet, colours, today);

  await form.protect("", { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, insertRows: true });
  await help.protect("", { selectLockedCells: true, selectUnlockedCells: true });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ─────────────────────────────── Request Form ───────────────────────────────

function buildForm(
  ws: ExcelJS.Worksheet,
  o: { today: string; request?: FormRequest; lastRow: number; ref: (name: ListName) => string; colours: ColourRef[] },
) {
  const req = o.request;
  const margin = LAST_COL + 1;
  ws.getColumn(1).width = 2.5;
  LINE_COLUMNS.forEach((c, i) => (ws.getColumn(FIRST_COL + i).width = c.width));
  ws.getColumn(margin).width = 2.5;

  // A marker the upload parser recognises the form by (invisible: 1pt white text in a 6pt row).
  ws.getRow(1).height = 6;
  Object.assign(ws.getCell("A1"), { value: TEMPLATE_MARKER, font: { size: 1, color: { argb: WHITE } } });

  // ── Title bar ──
  for (let c = 1; c <= margin; c++) ws.getCell(FORM.title, c).fill = solid(BRAND);
  ws.mergeCells(FORM.title, FIRST_COL, FORM.title, FIRST_COL + 5);
  Object.assign(ws.getCell(FORM.title, FIRST_COL), {
    value: "Sampling Request Form",
    font: { bold: true, size: 18, color: { argb: WHITE } },
    alignment: { vertical: "middle" },
  });
  ws.mergeCells(FORM.title, FIRST_COL + 6, FORM.title, LAST_COL);
  Object.assign(ws.getCell(FORM.title, FIRST_COL + 6), {
    value: {
      richText: [
        { text: "Sampling ERP\n", font: { bold: true, size: 10.5, color: { argb: WHITE } } },
        { text: "Quartz · Slabs · Tiles", font: { size: 8.5, color: { argb: "FFC9DDE2" } } },
      ],
    },
    alignment: { vertical: "middle", horizontal: "right", wrapText: true },
  });
  ws.getRow(FORM.title).height = 40;

  for (let c = 1; c <= margin; c++) ws.getCell(FORM.subtitle, c).fill = solid(TINT);
  ws.mergeCells(FORM.subtitle, FIRST_COL, FORM.subtitle, FIRST_COL + 6);
  Object.assign(ws.getCell(FORM.subtitle, FIRST_COL), {
    value: "One request per form. Fill in the cream boxes, save the file as .xlsx and email it to the Sampling In-charge.  Help: see the Instructions sheet.",
    font: { size: 9.5, color: { argb: BRAND_DARK } },
    alignment: { vertical: "middle" },
  });
  ws.mergeCells(FORM.subtitle, FIRST_COL + 7, FORM.subtitle, LAST_COL);
  Object.assign(ws.getCell(FORM.subtitle, FIRST_COL + 7), {
    value: `Version ${FORM_VERSION}  ·  Colour list as of ${formatDay(o.today)}`,
    font: { size: 8.5, color: { argb: MUTED } },
    alignment: { vertical: "middle", horizontal: "right" },
  });
  ws.getRow(FORM.subtitle).height = 22;
  ws.getRow(FORM.subtitle + 1).height = 10;

  // ── A. Request Details (labels above their boxes, like the web form) ──
  cardHeading(ws, FORM.detailsHeading, "A.  Request Details");
  (["requestDate", "customerName", "salesperson"] as const).forEach((f) => detailLabel(ws, FORM.detailLabels, f));
  ws.getRow(FORM.detailLabels).height = 21;

  const date = detailInput(ws, FORM.detailInputs, "requestDate", req?.requestDate ? isoToDbDate(req.requestDate) : null);
  date.numFmt = "dd-mmm-yyyy";
  date.dataValidation = {
    type: "date",
    operator: "between",
    allowBlank: true,
    formulae: [new Date(Date.UTC(2020, 0, 1)), new Date(Date.UTC(2100, 0, 1))],
    showInputMessage: true,
    promptTitle: DETAIL_FIELDS.requestDate.label,
    prompt: "Type the date, e.g. 07-Dec-2026, or press Ctrl + ; for today.",
    showErrorMessage: true,
    errorTitle: DETAIL_FIELDS.requestDate.label,
    error: "Enter a date, e.g. 07-Dec-2026.",
  };
  textValidation(detailInput(ws, FORM.detailInputs, "customerName", req?.customerName), 200, DETAIL_FIELDS.customerName.label, "The customer or project name.");
  textValidation(detailInput(ws, FORM.detailInputs, "salesperson", req?.salesperson), 120, DETAIL_FIELDS.salesperson.label, "Your name, spelt the same way every time.");
  ws.getRow(FORM.detailInputs).height = 26;

  hint(ws, FORM.detailHints, "requestDate", "e.g. 07-Dec-2026  ·  Ctrl + ; enters today");
  hint(ws, FORM.detailHints, "customerName", "Customer or project");
  hint(ws, FORM.detailHints, "salesperson", "Your name, spelt the same way every time");
  ws.getRow(FORM.detailHints).height = 17;

  detailLabel(ws, FORM.remarksLabel, "requestRemarks");
  ws.getRow(FORM.remarksLabel).height = 21;
  const remarks = detailInput(ws, FORM.remarksInput, "requestRemarks", req?.remarks);
  remarks.alignment = { vertical: "top", wrapText: true, indent: 1 };
  textValidation(remarks, 1000, DETAIL_FIELDS.requestRemarks.label, "Optional: anything about the request as a whole (deadline, delivery site, purpose).");
  ws.getRow(FORM.remarksInput).height = 36;
  ws.getRow(FORM.remarksInput + 1).height = 9;
  card(ws, FORM.detailsHeading, FORM.remarksInput + 1);
  ws.getRow(FORM.remarksInput + 2).height = 12;

  // ── B. Colour Names & Specifications ──
  const first = FORM.firstLine;
  const col = (key: LineColumnKey) => letter(colOf(key));
  const colRange = (key: LineColumnKey) => `${col(key)}${first}:${col(key)}${o.lastRow}`;

  cardHeading(ws, FORM.linesHeading, "B.  Colour Names & Specifications", FIRST_COL + 4);
  ws.mergeCells(FORM.linesHeading, FIRST_COL + 5, FORM.linesHeading, LAST_COL);
  const n = (req?.lines ?? []).filter((l) => l.colour).length;
  const total = (req?.lines ?? []).reduce((s, l) => s + (l.quantity ?? 0), 0);
  Object.assign(ws.getCell(FORM.linesHeading, FIRST_COL + 5), {
    value: {
      formula: `"Entered: "&COUNTA(${colRange("colour")})&IF(COUNTA(${colRange("colour")})=1," line"," lines")&"  ·  "&TEXT(SUM(${colRange("quantity")}),"#,##0")&" pcs"`,
      result: `Entered: ${n} ${n === 1 ? "line" : "lines"}  ·  ${total.toLocaleString("en-US")} pcs`,
    },
    font: { bold: true, size: 10, color: { argb: BRAND } },
    alignment: { vertical: "middle", horizontal: "right" },
  });

  // How to fill a line, in four steps.
  ws.mergeCells(FORM.steps, FIRST_COL, FORM.steps, LAST_COL);
  const num = (t: string): ExcelJS.RichText => ({ text: t, font: { bold: true, size: 9.5, color: { argb: BRAND } } });
  const txt = (t: string): ExcelJS.RichText => ({ text: t, font: { size: 9.5, color: { argb: INK } } });
  const dim = (t: string): ExcelJS.RichText => ({ text: t, font: { size: 9, color: { argb: MUTED } } });
  Object.assign(ws.getCell(FORM.steps, FIRST_COL), {
    value: {
      richText: [
        num("①  "), txt("Series"), dim("   ›   "),
        num("②  "), txt("Colour Name"), dim(" (only that series' colours; the code fills in itself)   ›   "),
        num("③  "), txt("Size · Thickness · Finish Type"), dim(" (pick, or type your own)   ›   "),
        num("④  "), txt("Quantity in pieces"),
      ],
    },
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.getRow(FORM.steps).height = 22;

  ws.mergeCells(FORM.legend, FIRST_COL, FORM.legend, LAST_COL);
  const swatch = (argb: string): ExcelJS.RichText => ({ text: "■ ", font: { size: 11, color: { argb } } });
  const key = (t: string): ExcelJS.RichText => ({ text: t, font: { size: 8.5, color: { argb: MUTED } } });
  Object.assign(ws.getCell(FORM.legend, FIRST_COL), {
    value: {
      richText: [
        swatch("FFF2D98D"), key("Fill in        "),
        swatch("FFCDD3D9"), key("Filled in for you        "),
        swatch("FFF19C9C"), key("Still needed on this line        "),
        swatch("FFF2B35E"), key("Not in the list: allowed, the Sampling In-charge checks it"),
      ],
    },
    alignment: { vertical: "middle", indent: 1 },
  });
  ws.getRow(FORM.legend).height = 18;

  const header = ws.getRow(FORM.header);
  LINE_COLUMNS.forEach((c, i) => {
    Object.assign(header.getCell(FIRST_COL + i), {
      value: c.header,
      font: { bold: true, size: 9.5, color: { argb: WHITE } },
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center", wrapText: true },
      border: box(BRAND_EDGE),
    });
  });
  header.height = 30;

  // Lines: cream boxes to type in, grey cells the form fills in.
  const byLabel = new Map(o.colours.map((c) => [colourLabel(c).toLowerCase(), c]));
  const byKey = new Map(o.colours.map((c) => [`${c.seriesName}|${c.name}`.toLowerCase(), c]));
  const textCols = new Set<LineColumnKey>(["series", "colour", "size", "thickness", "finish", "remarks"]);
  for (let r = first; r <= o.lastRow; r++) {
    const row = ws.getRow(r);
    row.height = 20;
    const data = req?.lines[r - first];
    LINE_COLUMNS.forEach((c, i) => {
      const cell = row.getCell(FIRST_COL + i);
      cell.border = box(GRID);
      if (c.key === "sno") {
        Object.assign(cell, { value: r - first + 1, font: { size: 9, color: { argb: MUTED } }, fill: solid(AUTO_FILL), alignment: { vertical: "middle", horizontal: "center" } });
        return;
      }
      if (c.key === "code") {
        const s = `$${col("series")}${r}`, d = `$${col("colour")}${r}`;
        const found = data?.colour ? byLabel.get(data.colour.toLowerCase()) ?? byKey.get(`${data.series}|${data.colour}`.toLowerCase()) : undefined;
        Object.assign(cell, {
          value: {
            formula: `IF(${d}="","",IFERROR(INDEX(${o.ref("colourCode")},MATCH(${d},${o.ref("colourLabel")},0))&"",IFERROR(INDEX(${o.ref("colourCode")},MATCH(${s}&"|"&${d},${o.ref("colourKey")},0))&"","")))`,
            result: found?.code ?? "",
          },
          font: { size: 10, color: { argb: INK } },
          fill: solid(AUTO_FILL),
          alignment: { vertical: "middle", horizontal: "center" },
        });
        return;
      }
      cell.protection = { locked: false };
      cell.fill = solid(INPUT_FILL);
      cell.font = { size: 10, color: { argb: INK } };
      cell.alignment = { vertical: "middle", horizontal: c.key === "quantity" ? "right" : "left", indent: c.key === "quantity" ? 0 : 1 };
      cell.numFmt = textCols.has(c.key) ? "@" : "#,##0";
      if (data) {
        const v = c.key === "quantity" ? data.quantity : c.key === "remarks" ? data.remarks ?? "" : data[c.key as "series" | "colour" | "size" | "thickness" | "finish"];
        if (v !== null && v !== "") cell.value = v;
      }
    });
  }
  ws.getRow(o.lastRow + 1).height = 9;
  card(ws, FORM.linesHeading, o.lastRow + 1);

  // ── Dropdowns and checks (one range per column; formulas are relative to the first line, as in Excel) ──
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
  const series = `$${col("series")}${first}`;
  dv.add(colRange("series"), list(o.ref("series"), "Series not in the list", "This series is not in the colour list. Click Yes to keep it (for a new colour), or No to pick from the list."));
  dv.add(
    colRange("colour"),
    list(
      `IF(${series}="",${o.ref("colourLabel")},OFFSET(Lists!$${LIST_COL.colourName}$1,MATCH(${series},${o.ref("colourSeries")},0),0,COUNTIF(${o.ref("colourSeries")},${series}),1))`,
      "Colour not in the list",
      "This colour is not in the colour list, or not in the Series picked. Click Yes to keep it as a new colour (fill in its Series too), or No to pick again.",
    ),
  );
  const own = (what: string, eg: string) => `Not a standard ${what}. Click Yes to keep your own ${what} (e.g. ${eg}); the Sampling In-charge checks it. Click No to pick from the list.`;
  dv.add(colRange("size"), list(o.ref("size"), "Size not in the list", own("size", "12x24")));
  dv.add(colRange("thickness"), list(o.ref("thickness"), "Thickness not in the list", own("thickness", "15mm")));
  dv.add(colRange("finish"), list(o.ref("finish"), "Finish not in the list", own("finish", "Matt")));
  dv.add(colRange("quantity"), {
    type: "whole",
    operator: "between",
    allowBlank: true,
    formulae: [1, MAX_LINE_QTY],
    showErrorMessage: true,
    errorTitle: "Quantity (pcs)",
    error: `Enter a whole number of pieces, from 1 to ${MAX_LINE_QTY.toLocaleString("en-IN")}.`,
  });
  dv.add(colRange("remarks"), {
    type: "textLength",
    operator: "lessThanOrEqual",
    allowBlank: true,
    formulae: [500],
    showErrorMessage: true,
    errorTitle: "Remarks",
    error: "Keep line remarks under 500 characters.",
  });

  // Live checks: red = a started line still needs this box; amber = not in the list (allowed, checked on upload).
  const inputs = `$${col("series")}${first}:$${col("colour")}${first},$${col("size")}${first}:$${col("remarks")}${first}`;
  const missing: ExcelJS.ConditionalFormattingRule["style"] = { fill: { type: "pattern", pattern: "solid", bgColor: { argb: MISSING_FILL } }, font: { color: { argb: MISSING_INK } } };
  const notListed: ExcelJS.ConditionalFormattingRule["style"] = { fill: { type: "pattern", pattern: "solid", bgColor: { argb: NOT_LISTED_FILL } }, font: { color: { argb: NOT_LISTED_INK } } };
  let priority = 1;
  for (const k of ["colour", "size", "thickness", "finish", "quantity"] as const) {
    const at = `${col(k)}${first}`;
    ws.addConditionalFormatting({
      ref: colRange(k),
      rules: [{ type: "expression", priority: priority++, formulae: [`AND(COUNTA(${inputs})>0,${at}="")`], style: missing }],
    });
  }
  const at = (k: LineColumnKey) => `$${col(k)}${first}`;
  const notIn = (k: LineColumnKey, listName: ListName) => ({
    ref: colRange(k),
    rules: [{ type: "expression" as const, priority: priority++, formulae: [`AND(${at(k)}<>"",COUNTIF(${o.ref(listName)},${at(k)})=0)`], style: notListed }],
  });
  ws.addConditionalFormatting(notIn("series", "series"));
  ws.addConditionalFormatting({
    ref: colRange("colour"),
    rules: [
      {
        type: "expression",
        priority: priority++,
        formulae: [
          `AND(${at("colour")}<>"",COUNTIFS(${o.ref("colourName")},${at("colour")},${o.ref("colourSeries")},IF(${at("series")}="","*",${at("series")}))+COUNTIF(${o.ref("colourLabel")},${at("colour")})+COUNTIF(${o.ref("colourCode")},${at("colour")})=0)`,
        ],
        style: notListed,
      },
    ],
  });
  ws.addConditionalFormatting(notIn("size", "size"));
  ws.addConditionalFormatting(notIn("thickness", "thickness"));
  ws.addConditionalFormatting(notIn("finish", "finish"));
}

/** A white card: a light outline from `top` to `bottom`, columns A to the right margin. */
function card(ws: ExcelJS.Worksheet, top: number, bottom: number) {
  const right = LAST_COL + 1;
  for (let c = 1; c <= right; c++) {
    edge(ws.getCell(top, c), "top", line(CARD_EDGE));
    edge(ws.getCell(bottom, c), "bottom", line(CARD_EDGE));
  }
  for (let r = top; r <= bottom; r++) {
    edge(ws.getCell(r, 1), "left", line(CARD_EDGE));
    edge(ws.getCell(r, right), "right", line(CARD_EDGE));
  }
}

function cardHeading(ws: ExcelJS.Worksheet, row: number, text: string, toCol = LAST_COL) {
  ws.mergeCells(row, FIRST_COL, row, toCol);
  Object.assign(ws.getCell(row, FIRST_COL), { value: text, font: { bold: true, size: 12, color: { argb: INK } }, alignment: { vertical: "middle" } });
  for (let c = FIRST_COL; c <= LAST_COL; c++) edge(ws.getCell(row, c), "bottom", line(DIVIDER));
  ws.getRow(row).height = 28;
}

function detailLabel(ws: ExcelJS.Worksheet, row: number, f: DetailField) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  const { label, required } = DETAIL_FIELDS[f];
  Object.assign(ws.getCell(row, from), {
    value: required
      ? { richText: [{ text: `${label} `, font: { bold: true, size: 9.5, color: { argb: INK } } }, { text: "*", font: { bold: true, size: 9.5, color: { argb: RED } } }] }
      : label,
    font: { bold: true, size: 9.5, color: { argb: INK } },
    alignment: { vertical: "bottom" },
  });
}

/** A cream input box under its label. Neighbouring boxes are kept apart by a white gap. */
function detailInput(ws: ExcelJS.Worksheet, row: number, f: DetailField, value: ExcelJS.CellValue | undefined) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  const gap = line(WHITE, "thick");
  for (let c = from; c <= to; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = solid(INPUT_FILL);
    cell.protection = { locked: false };
    cell.border = {
      top: line(INPUT_EDGE),
      bottom: line(INPUT_EDGE),
      ...(c === from ? { left: from === FIRST_COL ? line(INPUT_EDGE) : gap } : {}),
      ...(c === to ? { right: to === LAST_COL ? line(INPUT_EDGE) : gap } : {}),
    };
  }
  const cell = ws.getCell(row, from);
  if (value !== null && value !== undefined && value !== "") cell.value = value;
  cell.font = { size: 11, color: { argb: INK } };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  if (f !== "requestDate") cell.numFmt = "@";
  return cell;
}

function hint(ws: ExcelJS.Worksheet, row: number, f: DetailField, text: string) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  Object.assign(ws.getCell(row, from), { value: text, font: { italic: true, size: 8.5, color: { argb: SOFT } }, alignment: { vertical: "top", indent: 1 } });
}

function textValidation(cell: ExcelJS.Cell, max: number, title: string, prompt: string) {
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
    error: `Keep it under ${max} characters.`,
  };
}

// ─────────────────────────────── Instructions ───────────────────────────────

function buildInstructions(ws: ExcelJS.Worksheet, today: string, lineRows: number) {
  const L = 2, R = 6; // content in B:F
  [2.5, 6, 24, 15, 56, 24, 2.5].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const wrap: Partial<ExcelJS.Alignment> = { vertical: "top", wrapText: true };
  // Merged cells don't grow with wrapped text, so heights are set from the text length.
  const fit = (text: string, chars: number, per = 14.5) => Math.max(18, per * Math.ceil(text.length / chars) + 4);
  let r = 1;
  ws.getRow(r).height = 6;
  r++;

  for (let c = 1; c <= R + 1; c++) ws.getCell(r, c).fill = solid(BRAND);
  ws.mergeCells(r, L, r, R - 1);
  Object.assign(ws.getCell(r, L), { value: "How to fill in the Sampling Request Form", font: { bold: true, size: 16, color: { argb: WHITE } }, alignment: { vertical: "middle" } });
  Object.assign(ws.getCell(r, R), {
    value: { richText: [{ text: "Sampling ERP\n", font: { bold: true, size: 10, color: { argb: WHITE } } }, { text: `Form version ${FORM_VERSION}`, font: { size: 8.5, color: { argb: "FFC9DDE2" } } }] },
    alignment: { vertical: "middle", horizontal: "right", wrapText: true },
  });
  ws.getRow(r).height = 38;
  r++;
  for (let c = 1; c <= R + 1; c++) ws.getCell(r, c).fill = solid(TINT);
  ws.mergeCells(r, L, r, R);
  Object.assign(ws.getCell(r, L), {
    value: "The company's standard form for sample requests. The same fields as the Request Form in the ERP. Two minutes to read.",
    font: { size: 9.5, color: { argb: BRAND_DARK } },
    alignment: { vertical: "middle" },
  });
  ws.getRow(r).height = 22;
  r += 2;

  const section = (title: string) => {
    ws.mergeCells(r, L, r, R);
    Object.assign(ws.getCell(r, L), { value: title, font: { bold: true, size: 12, color: { argb: BRAND } }, alignment: { vertical: "bottom" } });
    for (let c = L; c <= R; c++) edge(ws.getCell(r, c), "bottom", line(BRAND, "medium"));
    ws.getRow(r).height = 24;
    r++;
    ws.getRow(r).height = 6;
    r++;
  };
  const para = (text: string) => {
    ws.mergeCells(r, L, r, R);
    Object.assign(ws.getCell(r, L), { value: text, font: { size: 10, color: { argb: INK } }, alignment: wrap });
    ws.getRow(r).height = fit(text, 128);
    r++;
  };

  section("Quick start");
  const steps: [string, string][] = [
    ["Request Details.", " Fill in the Date of Request, the Customer Name and your name as Salesperson. Request Remarks are optional: use them for anything about the request as a whole."],
    ["Series, then Colour Name.", " Pick the Series first. The Colour Name list then shows only that series' colours, and the Colour Code fills in by itself. Colours without a code are in the list too; their Colour Code stays empty."],
    ["Specification and quantity.", " Pick the Size, Thickness and Finish Type (or type your own), and enter the Quantity in pieces. One row per colour and specification: the same colour in two sizes is two rows."],
    ["Save and send.", " Save the file as an Excel Workbook (.xlsx), e.g. 'Request - Customer - date.xlsx', and email it to the Sampling In-charge. One form per request: for another customer, use a fresh copy."],
  ];
  steps.forEach(([lead, rest], i) => {
    Object.assign(ws.getCell(r, L), {
      value: i + 1,
      font: { bold: true, size: 12, color: { argb: WHITE } },
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center" },
      border: { top: line(WHITE, "thick"), bottom: line(WHITE, "thick") },
    });
    ws.mergeCells(r, L + 1, r, R);
    Object.assign(ws.getCell(r, L + 1), {
      value: { richText: [{ text: lead, font: { bold: true, size: 10.5, color: { argb: INK } } }, { text: rest, font: { size: 10.5, color: { argb: INK } } }] },
      alignment: { vertical: "middle", wrapText: true, indent: 1 },
    });
    ws.getRow(r).height = Math.max(34, fit(lead + rest, 112, 15));
    r++;
  });
  r++;

  section("What to enter");
  const fields: [string, string, string, string][] = [
    [DETAIL_FIELDS.requestDate.label, "Required", "The date of the request. Type it, or press Ctrl + ; for today.", "07-Dec-2026"],
    [DETAIL_FIELDS.customerName.label, "Required", "The customer or project name.", "Acme Kitchens"],
    [DETAIL_FIELDS.salesperson.label, "Required", "Your name, spelt the same way every time.", "Ravi Kumar"],
    [DETAIL_FIELDS.requestRemarks.label, "Optional", "Notes for the whole request, up to 1,000 characters.", "Needed by Friday"],
    ["Series", "Recommended", "The colour series, from the list. It narrows the Colour Name list to that series.", "Aurora"],
    ["Colour Name", "Required", "Pick from the list, or type the exact colour name or code.", "Brilliant White"],
    ["Colour Code", "Automatic", "Filled in from the colour picked. Empty for colours without a code, or for a new colour.", "1003"],
    ["Size (inches)", "Required", "Pick from the list, or type another size.", "5×10"],
    ["Thickness", "Required", "Pick from the list, or type another thickness.", "20mm"],
    ["Finish Type", "Required", "Pick from the list, or type another finish.", "Polish"],
    ["Quantity (pcs)", "Required", `Whole number of pieces, 1 to ${MAX_LINE_QTY.toLocaleString("en-IN")}.`, "4"],
    ["Remarks", "Optional", "Notes for that line only, up to 500 characters.", "For the island top"],
  ];
  // Field spans B:C, then Required (D), What to enter (E), Example (F).
  ws.mergeCells(r, L, r, L + 1);
  [["Field", L], ["Required", L + 2], ["What to enter", L + 3], ["Example", L + 4]].forEach(([h, c]) =>
    Object.assign(ws.getCell(r, c as number), { value: h, font: { bold: true, size: 10, color: { argb: WHITE } }, fill: solid(BRAND), alignment: { vertical: "middle", indent: 1 }, border: box(BRAND_EDGE) }),
  );
  ws.getCell(r, L + 1).fill = solid(BRAND);
  ws.getRow(r).height = 22;
  r++;
  fields.forEach(([field, need, what, eg], i) => {
    ws.mergeCells(r, L, r, L + 1);
    const tone = need === "Required" ? RED : need === "Automatic" ? MUTED : need === "Recommended" ? BRAND : INK;
    const shade = i % 2 === 1 ? solid(BAND) : solid(WHITE);
    const cells: [number, ExcelJS.CellValue, Partial<ExcelJS.Font>][] = [
      [L, field, { bold: true, size: 10, color: { argb: INK } }],
      [L + 2, need, { bold: need === "Required", size: 10, color: { argb: tone } }],
      [L + 3, what, { size: 10, color: { argb: INK } }],
      [L + 4, eg, { italic: true, size: 10, color: { argb: MUTED } }],
    ];
    for (const [c, v, font] of cells) Object.assign(ws.getCell(r, c), { value: v, font, alignment: { vertical: "top", wrapText: true, indent: 1 } });
    for (let c = L; c <= R; c++) Object.assign(ws.getCell(r, c), { fill: shade, border: box(GRID) });
    ws.getRow(r).height = Math.max(fit(what, 68), fit(eg, 26));
    r++;
  });
  r++;

  section("The colours of the boxes");
  const legend: [string, string, string][] = [
    [INPUT_FILL, "Fill in", "Cream boxes are the ones you type in or pick from a list. Everything else is locked."],
    [AUTO_FILL, "Filled in for you", "S.No and Colour Code. The Colour Code appears once the colour is picked."],
    [MISSING_FILL, "Still needed", "Red: this line has something in it, but this box is still empty. Fill it in, or clear the whole line."],
    [NOT_LISTED_FILL, "Not in the list", "Amber: a value that is not in the list (a new colour, size, thickness or finish). That's allowed: the Sampling In-charge checks it when the form is uploaded."],
  ];
  for (const [fill, name, text] of legend) {
    Object.assign(ws.getCell(r, L), { fill: solid(fill), border: box(GRID) });
    Object.assign(ws.getCell(r, L + 1), { value: name, font: { bold: true, size: 10, color: { argb: INK } }, alignment: { vertical: "middle", indent: 1 } });
    ws.mergeCells(r, L + 2, r, R);
    Object.assign(ws.getCell(r, L + 2), { value: text, font: { size: 10, color: { argb: INK } }, alignment: { vertical: "middle", wrapText: true } });
    ws.getRow(r).height = Math.max(22, fit(text, 100));
    r++;
  }
  r++;

  section("A colour, size or finish that isn't in the list");
  para("Type it in. Excel says the value doesn't match the list: click Yes to keep it. The box turns amber, and the Sampling In-charge checks the value when the form is uploaded. For a new colour, also fill in its Series.");
  para("If the colour should be in the list but isn't, ask the Sampling In-charge for a fresh form: it always has the latest colour list.");
  r++;

  section("More lines, fewer lines");
  para(`The form has ${lineRows} lines. Fill them from the top; empty lines are ignored. Need more? Right-click a row number inside the table and choose Insert: the new row keeps the dropdowns and checks.`);
  para("To remove a line, select its cream boxes from Series to Remarks and press Delete.");
  r++;

  section("Before you send");
  for (const text of [
    "Date of Request, Customer Name and Salesperson are filled in.",
    "Every line has a Colour Name, Size, Thickness, Finish Type and Quantity: no red boxes are left.",
    "Amber boxes are intended (a new colour or specification).",
    "The file is saved as .xlsx: not a PDF, a photo or a screenshot.",
  ]) {
    Object.assign(ws.getCell(r, L), { value: "☐", font: { size: 13, color: { argb: BRAND } }, alignment: { vertical: "middle", horizontal: "center" } });
    ws.mergeCells(r, L + 1, r, R);
    Object.assign(ws.getCell(r, L + 1), { value: text, font: { size: 10.5, color: { argb: INK } }, alignment: { vertical: "middle", indent: 1 } });
    ws.getRow(r).height = 20;
    r++;
  }
  r++;
  ws.mergeCells(r, L, r, R);
  for (let c = L; c <= R; c++) edge(ws.getCell(r, c), "top", line(DIVIDER));
  const foot = `Form version ${FORM_VERSION}, generated by the Sampling ERP on ${formatDay(today)} with that day's colour list and options.`;
  Object.assign(ws.getCell(r, L), { value: foot, font: { italic: true, size: 9, color: { argb: MUTED } }, alignment: { vertical: "middle" } });
  ws.getRow(r).height = 22;

  ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };
}

// ─────────────────────────────── Colour List ───────────────────────────────

function buildColourList(ws: ExcelJS.Worksheet, colours: ColourRef[], today: string) {
  const L = 2, R = 6; // B:F
  [2.5, 7, 18, 13, 38, 14, 2.5].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getRow(1).height = 6;

  for (let c = 1; c <= R + 1; c++) ws.getCell(2, c).fill = solid(BRAND);
  ws.mergeCells(2, L, 2, R - 1);
  Object.assign(ws.getCell(2, L), { value: "Colour List", font: { bold: true, size: 16, color: { argb: WHITE } }, alignment: { vertical: "middle" } });
  Object.assign(ws.getCell(2, R), {
    value: { richText: [{ text: "Sampling ERP\n", font: { bold: true, size: 10, color: { argb: WHITE } } }, { text: `as of ${formatDay(today)}`, font: { size: 8.5, color: { argb: "FFC9DDE2" } } }] },
    alignment: { vertical: "middle", horizontal: "right", wrapText: true },
  });
  ws.getRow(2).height = 36;

  const seriesCount = new Set(colours.map((c) => c.seriesName)).size;
  for (let c = 1; c <= R + 1; c++) ws.getCell(3, c).fill = solid(TINT);
  ws.mergeCells(3, L, 3, R);
  Object.assign(ws.getCell(3, L), {
    value: `${colours.length} colours in ${seriesCount} series. In the Request Form, pick the Series first, then the Colour Name. A dash (—) means the colour has no code.`,
    font: { size: 9.5, color: { argb: BRAND_DARK } },
    alignment: { vertical: "middle", wrapText: true, indent: 1 },
  });
  ws.getRow(3).height = 34;

  const head = ["S.No", "Series", "Colour Code", "Colour Name", "Status"];
  head.forEach((h, i) =>
    Object.assign(ws.getCell(4, L + i), {
      value: h,
      font: { bold: true, size: 10, color: { argb: WHITE } },
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: i === 3 ? "left" : "center", indent: i === 3 ? 1 : 0 },
      border: box(BRAND_EDGE),
    }),
  );
  ws.getRow(4).height = 24;

  let shade = false;
  let prevSeries = "";
  colours.forEach((c, i) => {
    if (c.seriesName !== prevSeries) {
      shade = !shade;
      prevSeries = c.seriesName;
    }
    const r = 5 + i;
    const off = c.status === "DISCONTINUED";
    const values: ExcelJS.CellValue[] = [i + 1, c.seriesName, c.code ?? "—", c.name, off ? "Discontinued" : "Active"];
    values.forEach((v, j) =>
      Object.assign(ws.getCell(r, L + j), {
        value: v,
        font: { size: 10, bold: j === 3 && !off, color: { argb: j === 4 && off ? "FFB45309" : off ? MUTED : j === 0 ? MUTED : INK } },
        fill: solid(shade ? WHITE : BAND),
        border: box(GRID),
        alignment: { vertical: "middle", horizontal: j === 3 ? "left" : "center", indent: j === 3 ? 1 : 0 },
      }),
    );
    ws.getRow(r).height = 18;
  });
  ws.autoFilter = { from: { row: 4, column: L }, to: { row: 4, column: R } };
  ws.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    printTitlesRow: "4:4",
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
  };
}

// ── helpers ──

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

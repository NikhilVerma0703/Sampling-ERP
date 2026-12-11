// The Sampling Request Form as an Excel workbook: the company's standard form
// for sample requests. The requester fills it, saves it and emails it to the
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
// Look: a printed business form. A letterhead (title, subtitle, teal rule), teal section
// bars, shaded captions above white entry boxes, one typeface (Arial) and a
// grid that reads the same on screen and on paper. White boxes take input; grey
// cells are filled in by the form; red and amber are live checks.
//
// Dropdowns use the "warning" error style, so a value that isn't in the list (a
// new size, a new colour) can still be typed: Excel asks, the requester clicks
// Yes, the cell turns amber, and the upload screen flags it for the In-charge.
// The Colour Name list follows the row's Series, and the Colour Code fills in by
// itself. The form sheet is protected without a password so its labels,
// headings and lookups stay intact; only the white boxes can be typed in.

import ExcelJS from "exceljs";
import { colourLabel, type ColourRef } from "@/lib/domain/colours";
import { normKey } from "@/lib/domain/normalize";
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
  /** Company name for the letterhead and the page footer (optional). */
  company?: string | null;
};

// ── Look: the web app's teal, one typeface, quiet greys ──
const FONT = "Arial";
const BRAND = "FF0F4C5C"; // section bars, table heading
const BRAND_DARK = "FF0A3540"; // title
const BRAND_MID = "FF1F6D80"; // small accents
const BRAND_TINT = "FFE4EFF2"; // the column guide above the heading
const BRAND_EDGE = "FF3B6E7B"; // lines inside the teal heading
const ON_BRAND = "FFC4DDE3"; // secondary text on teal
const INK = "FF17252D";
const BODY = "FF33434E";
const MUTED = "FF5E6E79";
const HINT = "FF77858F";
const WHITE = "FFFFFFFF";
const RED = "FFC0392B";
const RULE = "FFCAD3DA";
const GRID = "FFC9D2D9";
const BOX_EDGE = "FF94A3AF";
/** Captions above the entry boxes. */
const CAPTION_FILL = "FFEDF1F4";
/** Boxes to type in. */
const INPUT_FILL = WHITE;
/** Cells the form fills in itself. */
const AUTO_FILL = "FFE5EAEE";
/** A line (or request) that has data but is missing this required box. */
const MISSING_FILL = "FFF8D7D3";
const MISSING_INK = "FF8E2419";
/** Not in the list: allowed, checked by the In-charge on upload. */
const NOT_LISTED_FILL = "FFFBE3B9";
const NOT_LISTED_INK = "FF7F4500";
const BAND = "FFF5F7F9";
const ACTIVE_INK = "FF1D6B45";
const DISCONTINUED_INK = "FF9A5300";

const font = (size: number, color = INK, more: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size, color: { argb: color }, ...more });
const run = (text: string, size: number, color = INK, more: Partial<ExcelJS.Font> = {}): ExcelJS.RichText => ({ text, font: font(size, color, more) });
const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const line = (argb: string, style: ExcelJS.BorderStyle = "thin"): Partial<ExcelJS.Border> => ({ style, color: { argb } });
const box = (argb: string): Partial<ExcelJS.Borders> => ({ top: line(argb), left: line(argb), bottom: line(argb), right: line(argb) });
/** Adds one side to a cell's border without losing the others. */
const edge = (cell: ExcelJS.Cell, side: "top" | "left" | "bottom" | "right", b: Partial<ExcelJS.Border>) => {
  cell.border = { ...(cell.border ?? {}), [side]: b };
};
/** The outline of a block of cells (merged or not). */
function outline(ws: ExcelJS.Worksheet, top: number, left: number, bottom: number, right: number, b: Partial<ExcelJS.Border>) {
  for (let c = left; c <= right; c++) {
    edge(ws.getCell(top, c), "top", b);
    edge(ws.getCell(bottom, c), "bottom", b);
  }
  for (let r = top; r <= bottom; r++) {
    edge(ws.getCell(r, left), "left", b);
    edge(ws.getCell(r, right), "right", b);
  }
}
/** "08-Dec-2026", the way the form shows dates. */
const day = (iso: string) => formatDay(iso).replace(/ /g, "-");
/** Text for a page header or footer ("&" is a code there). */
const hf = (text: string) => text.replace(/&/g, "&&");
const footerFont = `&"${FONT},Regular"&8&K5E6E79`;

/** Where each option list lives on the hidden Lists sheet (row 1 is a title; values from row 2). */
const LIST_COL = {
  size: "A",
  thickness: "B",
  finish: "C",
  series: "E",
  colourSeries: "G",
  colourName: "H",
  colourCode: "I",
  colourLabel: "J",
  colourKey: "K",
  colourPick: "L",
  pickSeries: "M",
} as const;
type ListName = keyof typeof LIST_COL;

export async function buildRequestTemplate(opts: TemplateOptions): Promise<Buffer> {
  const today = opts.generatedOn ?? todayIso();
  const company = opts.company?.trim() || null;
  const wb = new ExcelJS.Workbook();
  wb.creator = company ?? "Sampling ERP";
  wb.company = company ?? "";
  wb.title = "Sampling Request Form";
  wb.subject = "Sample request to the Sampling In-charge";
  wb.keywords = TEMPLATE_MARKER;
  wb.created = new Date();
  // The summary and the Colour Code lookups are recalculated when the file opens.
  wb.calcProperties.fullCalcOnLoad = true;

  const lines = opts.request?.lines ?? [];
  const lineRows = Math.max(opts.lineRows ?? FORM_LINE_ROWS, lines.length + 20);
  const lastRow = FORM.firstLine + lineRows - 1;
  const footer = (name: string) => ({
    oddFooter: `&L${footerFont}${hf(`${name}  |  Form version ${FORM_VERSION}`)}&C${footerFont}${hf(company ?? "")}&R${footerFont}Page &P of &N`,
  });

  const form = wb.addWorksheet(REQUEST_SHEET_NAME, {
    properties: { tabColor: { argb: BRAND } },
    views: [
      {
        state: "frozen",
        ySplit: FORM.header,
        xSplit: 0,
        topLeftCell: `A${FORM.firstLine}`,
        activeCell: `${letter(DETAIL_SPANS.requestDate[0])}${FORM.detailInputs}`,
        showGridLines: false,
        showRowColHeaders: false,
        zoomScale: 100,
      },
    ],
    headerFooter: footer("Sampling Request Form"),
  });
  const help = wb.addWorksheet("Instructions", {
    properties: { tabColor: { argb: BRAND_MID } },
    views: [{ showGridLines: false, showRowColHeaders: false }],
    headerFooter: footer("Sampling Request Form: Instructions"),
  });
  const colourSheet = wb.addWorksheet("Colour List", {
    properties: { tabColor: { argb: "FF8FB3BC" } },
    views: [{ state: "frozen", ySplit: COLOUR_LIST.header, showGridLines: false, showRowColHeaders: false }],
    headerFooter: footer("Sampling Request Form: Colour List"),
  });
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
  // The Colour Name dropdown (picked first), with the series each entry fills in.
  const picks = colourPickList(colours);
  put("colourPick", "Colour Name (A to Z)", picks.map((p) => p.text));
  put("pickSeries", "Its series", picks.map((p) => p.colour.seriesName));
  lists.getCell("Z1").value = TEMPLATE_MARKER;
  const ref = (name: ListName) => `Lists!$${LIST_COL[name]}$2:$${LIST_COL[name]}$${ends[name]}`;

  buildForm(form, { today, company, request: opts.request, lastRow, ref, colours });
  buildInstructions(help, { today, company, lineRows });
  buildColourList(colourSheet, { colours, today, company });

  await form.protect("", { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, insertRows: true });
  await help.protect("", { selectLockedCells: true, selectUnlockedCells: true });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ─────────────────────────────── Shared parts ───────────────────────────────

/**
 * The letterhead every sheet opens with: the title over two rows, a line under
 * it running the full width, and a teal rule. Up to two `meta` lines can be set
 * right-aligned beside the title.
 */
function letterhead(
  ws: ExcelJS.Worksheet,
  o: {
    left: number;
    right: number;
    title: string;
    subtitle: ExcelJS.RichText[];
    meta?: { from: number; lines: string[] };
  },
) {
  ws.getRow(1).height = 6;
  [2, 3, 4].forEach((r) => (ws.getRow(r).height = 18));
  const titleTo = o.meta ? o.meta.from - 1 : o.right;
  ws.mergeCells(2, o.left, 3, titleTo);
  Object.assign(ws.getCell(2, o.left), { value: o.title, font: font(20, BRAND_DARK, { bold: true }), alignment: { vertical: "middle" } });
  ws.mergeCells(4, o.left, 4, o.right);
  Object.assign(ws.getCell(4, o.left), { value: { richText: o.subtitle }, alignment: { vertical: "top" } });

  if (o.meta) {
    const from = o.meta.from;
    o.meta.lines.slice(0, 2).forEach((text, i) => {
      const r = 2 + i;
      ws.mergeCells(r, from, r, o.right);
      Object.assign(ws.getCell(r, from), { value: text, font: font(9, i === 0 ? BODY : MUTED, { bold: i === 0 }), alignment: { vertical: "middle", horizontal: "right" } });
    });
  }
  for (let c = o.left; c <= o.right; c++) edge(ws.getCell(4, c), "bottom", line(BRAND, "medium"));
  ws.getRow(5).height = 12;
}

/** A teal section bar: the heading on the left, optional text on the right. */
function sectionBar(ws: ExcelJS.Worksheet, row: number, left: number, right: number, text: string, side?: { from: number; value: ExcelJS.CellValue }) {
  const to = side ? side.from - 1 : right;
  for (let c = left; c <= right; c++) ws.getCell(row, c).fill = solid(BRAND);
  if (to > left) ws.mergeCells(row, left, row, to);
  Object.assign(ws.getCell(row, left), { value: text.toUpperCase(), font: font(10.5, WHITE, { bold: true }), alignment: { vertical: "middle", indent: 1 } });
  if (side) {
    if (right > side.from) ws.mergeCells(row, side.from, row, right);
    Object.assign(ws.getCell(row, side.from), { value: side.value, font: font(9, ON_BRAND, { bold: true }), alignment: { vertical: "middle", horizontal: "right", indent: 1 } });
  }
  ws.getRow(row).height = 22;
}

/** Row height for wrapped text in a merged cell (merged cells don't grow by themselves). */
function fitHeight(text: string, widthUnits: number, size = 10.5, min = 18) {
  // A column width unit is about 7 px; an average Arial character about 0.6 × the point size in px.
  const perLine = Math.max(10, Math.floor((widthUnits * 7) / (size * 0.6)));
  const lines = text.split("\n").reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0);
  return Math.max(min, Math.ceil(lines * size * 1.25 + 8));
}

const widthOf = (ws: ExcelJS.Worksheet, from: number, to: number) => {
  let w = 0;
  for (let c = from; c <= to; c++) w += ws.getColumn(c).width ?? 9;
  return w;
};

// ─────────────────────────────── Request Form ───────────────────────────────

function buildForm(
  ws: ExcelJS.Worksheet,
  o: { today: string; company: string | null; request?: FormRequest; lastRow: number; ref: (name: ListName) => string; colours: ColourRef[] },
) {
  const req = o.request;
  const margin = LAST_COL + 1;
  ws.getColumn(1).width = 2.5;
  LINE_COLUMNS.forEach((c, i) => (ws.getColumn(FIRST_COL + i).width = c.width));
  ws.getColumn(margin).width = 2.5;

  // A marker the upload parser recognises the form by (invisible: 1pt white text in a thin row).
  Object.assign(ws.getCell("A1"), { value: TEMPLATE_MARKER, font: { name: FONT, size: 1, color: { argb: WHITE } } });

  // ── Letterhead ──
  letterhead(ws, {
    left: FIRST_COL,
    right: LAST_COL,
    title: "Sampling Request Form",
    subtitle: [
      ...(o.company ? [run(`${o.company}   `, 9.5, BRAND_MID, { bold: true })] : []),
      run("Request for product samples. One form per customer request.", 9.5, MUTED),
    ],
  });

  // ── A. Request Details: captions above white boxes, side by side ──
  sectionBar(ws, FORM.detailsHeading, FIRST_COL, LAST_COL, "A.  Request Details", { from: colOf("finish"), value: "* Required" });
  const fields: DetailField[] = ["requestDate", "customerName", "salesperson", "requestRemarks"];
  for (const f of fields) caption(ws, FORM.detailLabels, f);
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
    prompt: "Type the date, e.g. 08-Dec-2026, or press Ctrl + ; for today.",
    showErrorMessage: true,
    errorTitle: DETAIL_FIELDS.requestDate.label,
    error: "Enter a date, e.g. 08-Dec-2026.",
  };
  textValidation(detailInput(ws, FORM.detailInputs, "customerName", req?.customerName), 200, DETAIL_FIELDS.customerName.label, "The customer or project name.");
  textValidation(detailInput(ws, FORM.detailInputs, "salesperson", req?.salesperson), 120, DETAIL_FIELDS.salesperson.label, "Your full name, spelt the same way on every form.");
  const remarks = detailInput(ws, FORM.detailInputs, "requestRemarks", req?.remarks);
  remarks.font = font(10, INK);
  remarks.alignment = { vertical: "middle", wrapText: true, indent: 1 };
  textValidation(remarks, 1000, DETAIL_FIELDS.requestRemarks.label, "Optional: anything about the request as a whole (deadline, delivery site, purpose).");
  ws.getRow(FORM.detailInputs).height = 30;

  hint(ws, FORM.detailHints, "requestDate", "e.g. 08-Dec-2026");
  hint(ws, FORM.detailHints, "customerName", "Customer or project name");
  hint(ws, FORM.detailHints, "salesperson", "Your full name");
  hint(ws, FORM.detailHints, "requestRemarks", "Optional: deadline, delivery site, purpose");
  ws.getRow(FORM.detailHints).height = 17;
  ws.getRow(FORM.detailHints + 1).height = 12;

  // ── B. Colour Names & Specifications ──
  const first = FORM.firstLine;
  const col = (key: LineColumnKey) => letter(colOf(key));
  const colRange = (key: LineColumnKey) => `${col(key)}${first}:${col(key)}${o.lastRow}`;
  const n = (req?.lines ?? []).filter((l) => l.colour).length;
  const total = (req?.lines ?? []).reduce((s, l) => s + (l.quantity ?? 0), 0);
  sectionBar(ws, FORM.linesHeading, FIRST_COL, LAST_COL, "B.  Colour Names & Specifications", {
    from: colOf("thickness"),
    value: {
      formula: `"Lines entered: "&COUNTA(${colRange("colour")})&"      Total quantity: "&TEXT(SUM(${colRange("quantity")}),"#,##0")&" pcs"`,
      result: `Lines entered: ${n}      Total quantity: ${total.toLocaleString("en-US")} pcs`,
    },
  });
  // The totals are worth reading: white, not the muted side text.
  ws.getCell(FORM.linesHeading, colOf("thickness")).font = font(9.5, WHITE, { bold: true });

  ws.mergeCells(FORM.note, FIRST_COL, FORM.note, LAST_COL);
  Object.assign(ws.getCell(FORM.note, FIRST_COL), {
    value: {
      richText: [
        run("Note: Select/enter the Colour Name first. The corresponding Series Name will be populated automatically.", 9.5, INK, { bold: true }),
        run(" The Colour Code fills in too.\n", 9.5, BODY),
        run("One line per colour and specification. A colour name used in more than one series is listed once for each series: pick the one with the right series.\n", 9.5, BODY),
        run("Red", 9.5, MISSING_INK, { bold: true }),
        run(" box: a required value is still missing on that line.      ", 9.5, BODY),
        run("Amber", 9.5, NOT_LISTED_INK, { bold: true }),
        run(" box: the value is not in the list. That is allowed; the Sampling In-charge reviews it on upload.", 9.5, BODY),
      ],
    },
    alignment: { vertical: "middle", wrapText: true, indent: 1 },
  });
  ws.getRow(FORM.note).height = 44;

  // How each column is filled, right above its heading.
  const guide: Record<LineColumnKey, string> = {
    sno: "AUTO",
    series: "AUTO",
    colour: "SELECT  ▼",
    code: "AUTO",
    size: "SELECT  ▼",
    thickness: "SELECT  ▼",
    finish: "SELECT  ▼",
    quantity: "NUMBER",
    remarks: "OPTIONAL",
  };
  LINE_COLUMNS.forEach((c, i) => {
    Object.assign(ws.getCell(FORM.guide, FIRST_COL + i), {
      value: guide[c.key],
      font: font(7.5, c.auto ? MUTED : BRAND_MID, { bold: true }),
      fill: solid(c.auto ? AUTO_FILL : BRAND_TINT),
      alignment: { vertical: "middle", horizontal: "center" },
      border: { top: line(c.auto ? AUTO_FILL : BRAND_TINT), left: line(WHITE), right: line(WHITE) },
    });
  });
  ws.getRow(FORM.guide).height = 16;

  const header = ws.getRow(FORM.header);
  LINE_COLUMNS.forEach((c, i) => {
    Object.assign(header.getCell(FIRST_COL + i), {
      value: c.required ? { richText: [run(c.header.replace(" (", "\n("), 10, WHITE, { bold: true }), run(" *", 10, "FFFFB4A8", { bold: true })] } : c.header,
      font: font(10, WHITE, { bold: true }),
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center", wrapText: true },
      border: box(BRAND_EDGE),
    });
  });
  header.height = 32;

  // Lines: white boxes to type in, grey cells the form fills in.
  const byLabel = new Map(o.colours.map((c) => [colourLabel(c).toLowerCase(), c]));
  const byKey = new Map(o.colours.map((c) => [`${c.seriesName}|${c.name}`.toLowerCase(), c]));
  const pickText = new Map(colourPickList(o.colours).map((p) => [p.colour, p.text]));
  const textCols = new Set<LineColumnKey>(["series", "colour", "size", "thickness", "finish", "remarks"]);
  // The Series of the Colour Name picked: from the dropdown entry, else a typed "Name | Series | Code" or code.
  const seriesOf = (d: string) =>
    `IF(${d}="","",IFERROR(INDEX(${o.ref("pickSeries")},MATCH(${d},${o.ref("colourPick")},0)),` +
    `IFERROR(INDEX(${o.ref("colourSeries")},MATCH(${d},${o.ref("colourLabel")},0)),` +
    `IFERROR(INDEX(${o.ref("colourSeries")},MATCH(${d},${o.ref("colourCode")},0)),""))))`;
  for (let r = first; r <= o.lastRow; r++) {
    const row = ws.getRow(r);
    row.height = 20;
    const data = req?.lines[r - first];
    const found = data?.colour ? byLabel.get(data.colour.toLowerCase()) ?? byKey.get(`${data.series}|${data.colour}`.toLowerCase()) : undefined;
    LINE_COLUMNS.forEach((c, i) => {
      const cell = row.getCell(FIRST_COL + i);
      cell.border = box(GRID);
      if (r === o.lastRow) edge(cell, "bottom", line(BRAND));
      if (c.key === "sno") {
        Object.assign(cell, { value: r - first + 1, font: font(9.5, MUTED), fill: solid(AUTO_FILL), alignment: { vertical: "middle", horizontal: "center" } });
        return;
      }
      if (c.key === "series") {
        // Filled in from the Colour Name. Left unlocked, with its dropdown, so a series can be picked
        // for a colour that is not in the list (picking one replaces the formula on that line).
        const typedNew = data?.colour && !found && data.series;
        Object.assign(cell, {
          value: typedNew ? data.series : { formula: seriesOf(`$${col("colour")}${r}`), result: found?.seriesName ?? "" },
          protection: { locked: false },
          font: font(10.5, INK),
          fill: solid(AUTO_FILL),
          alignment: { vertical: "middle", horizontal: "left", indent: 1 },
        });
        return;
      }
      if (c.key === "code") {
        const s = `$${col("series")}${r}`, d = `$${col("colour")}${r}`;
        Object.assign(cell, {
          value: {
            formula: `IF(${d}="","",IFERROR(INDEX(${o.ref("colourCode")},MATCH(${d},${o.ref("colourLabel")},0))&"",IFERROR(INDEX(${o.ref("colourCode")},MATCH(${s}&"|"&${d},${o.ref("colourKey")},0))&"",IFERROR(INDEX(${o.ref("colourCode")},MATCH(${d},${o.ref("colourCode")},0))&"",""))))`,
            result: found?.code ?? "",
          },
          font: font(10, BODY, { bold: true }),
          fill: solid(AUTO_FILL),
          alignment: { vertical: "middle", horizontal: "center" },
        });
        return;
      }
      cell.protection = { locked: false };
      cell.fill = solid(INPUT_FILL);
      cell.font = font(10.5, INK);
      // A long Colour Name ("Name | Series | Code" for a name in two series) shrinks to fit its box.
      cell.alignment = { vertical: "middle", horizontal: c.key === "quantity" ? "right" : "left", indent: 1, ...(c.key === "colour" ? { shrinkToFit: true } : {}) };
      cell.numFmt = textCols.has(c.key) ? "@" : "#,##0";
      if (data) {
        // A known colour is written as its dropdown entry, so its Series and Code fill in from it.
        const v =
          c.key === "quantity" ? data.quantity
          : c.key === "remarks" ? data.remarks ?? ""
          : c.key === "colour" && found ? pickText.get(found) ?? data.colour
          : data[c.key as "colour" | "size" | "thickness" | "finish"];
        if (v !== null && v !== "") cell.value = v;
      }
    });
  }

  // ── Dropdowns and checks (one range per column; formulas are relative to the first line, as in Excel) ──
  const list = (formula: string, title: string, error: string, prompt?: [string, string]): ExcelJS.DataValidation => ({
    type: "list",
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorStyle: "warning",
    errorTitle: title,
    error,
    ...(prompt ? { showInputMessage: true, promptTitle: prompt[0], prompt: prompt[1] } : {}),
  });
  const dv = rangeValidations(ws);
  const series = `$${col("series")}${first}`;
  const colourAt = `$${col("colour")}${first}`;
  dv.add(
    colRange("series"),
    list(o.ref("series"), "Series not in the list", "This series is not in the colour list. Click Yes to keep it (for a new colour), or No to pick from the list.", [
      "Series",
      "Fills in by itself from the Colour Name. Select a series yourself only for a new colour that is not in the list.",
    ]),
  );
  // Every colour (A to Z) to pick first; only when a Series was picked by hand on an empty line, that series' colours.
  dv.add(
    colRange("colour"),
    list(
      `IF(AND(${series}<>"",${colourAt}=""),OFFSET(Lists!$${LIST_COL.colourName}$1,MATCH(${series},${o.ref("colourSeries")},0),0,COUNTIF(${o.ref("colourSeries")},${series}),1),${o.ref("colourPick")})`,
      "Colour not in the list",
      "This colour is not in the list as typed. A name used in more than one series is listed once for each series: click No and pick the one with the right series. For a new colour, click Yes to keep it, then select its Series.",
      ["Colour Name", "Select or type the Colour Name first: its Series and Colour Code fill in by themselves."],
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

  // Live checks: red = a started line (or a form with lines) still needs this box; amber = not in the list (allowed, checked on upload).
  // A line is started by what is typed or picked: not by the Series, which holds a formula on every line.
  const inputs = `$${col("colour")}${first},$${col("size")}${first}:$${col("remarks")}${first}`;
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
  // A required request detail left empty once lines are entered.
  const anyLine = `COUNTA($${col("colour")}$${first}:$${col("colour")}$${o.lastRow},$${col("size")}$${first}:$${col("remarks")}$${o.lastRow})>0`;
  for (const f of ["requestDate", "customerName", "salesperson"] as const) {
    const [from, to] = DETAIL_SPANS[f];
    const at = `$${letter(from)}$${FORM.detailInputs}`;
    ws.addConditionalFormatting({
      ref: `${letter(from)}${FORM.detailInputs}:${letter(to)}${FORM.detailInputs}`,
      rules: [{ type: "expression", priority: priority++, formulae: [`AND(${anyLine},${at}="")`], style: missing }],
    });
  }
  const at = (k: LineColumnKey) => `$${col(k)}${first}`;
  const notIn = (k: LineColumnKey, listName: ListName) => ({
    ref: colRange(k),
    rules: [{ type: "expression" as const, priority: priority++, formulae: [`AND(${at(k)}<>"",COUNTIF(${o.ref(listName)},${at(k)})=0)`], style: notListed }],
  });
  ws.addConditionalFormatting(notIn("series", "series"));
  // A Series picked by hand that isn't the Colour Name's own series.
  ws.addConditionalFormatting({
    ref: colRange("series"),
    rules: [
      {
        type: "expression",
        priority: priority++,
        formulae: [`AND(${at("series")}<>"",IFERROR(INDEX(${o.ref("pickSeries")},MATCH(${at("colour")},${o.ref("colourPick")},0))<>${at("series")},FALSE))`],
        style: notListed,
      },
    ],
  });
  // Listed = a dropdown entry, a "Name | Series | Code" label or a code, or a name of the Series picked by hand.
  ws.addConditionalFormatting({
    ref: colRange("colour"),
    rules: [
      {
        type: "expression",
        priority: priority++,
        formulae: [
          `AND(${at("colour")}<>"",COUNTIF(${o.ref("colourPick")},${at("colour")})+COUNTIF(${o.ref("colourLabel")},${at("colour")})+COUNTIF(${o.ref("colourCode")},${at("colour")})+IF(${at("series")}="",0,COUNTIFS(${o.ref("colourName")},${at("colour")},${o.ref("colourSeries")},${at("series")}))=0)`,
        ],
        style: notListed,
      },
    ],
  });
  ws.addConditionalFormatting(notIn("size", "size"));
  ws.addConditionalFormatting(notIn("thickness", "thickness"));
  ws.addConditionalFormatting(notIn("finish", "finish"));

  // ── Print: A4 landscape, one page wide. The column guide and heading repeat on every page. ──
  const pageHeight = (8.27 - 0.45 - 0.6) * 72; // points between the top and bottom margins
  let top = 0;
  for (let r = 1; r <= FORM.header; r++) top += ws.getRow(r).height ?? 15;
  const repeat = (ws.getRow(FORM.guide).height ?? 15) + (ws.getRow(FORM.header).height ?? 15);
  const body = (o.lastRow - first + 1) * 20;
  // As few pages as keep the print at 75% or more (a blank 50-line form: two pages).
  let pages = 1;
  while ((pageHeight * pages) / (top + repeat * (pages - 1) + body) < 0.75) pages++;
  ws.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: pages,
    horizontalCentered: true,
    printTitlesRow: `${FORM.guide}:${FORM.header}`,
    printArea: `A1:${letter(margin)}${o.lastRow}`,
    margins: { left: 0.3, right: 0.3, top: 0.45, bottom: 0.6, header: 0.2, footer: 0.25 },
  };
}

/** A shaded caption above its box: "Customer Name *". */
function caption(ws: ExcelJS.Worksheet, row: number, f: DetailField) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  const { label, required } = DETAIL_FIELDS[f];
  Object.assign(ws.getCell(row, from), {
    value: required ? { richText: [run(label, 10, INK, { bold: true }), run(" *", 10, RED, { bold: true })] } : label,
    font: font(10, INK, { bold: true }),
    alignment: { vertical: "middle", indent: 1 },
  });
  for (let c = from; c <= to; c++) ws.getCell(row, c).fill = solid(CAPTION_FILL);
  outline(ws, row, from, row, to, line(BOX_EDGE));
}

/** A white entry box under its caption. */
function detailInput(ws: ExcelJS.Worksheet, row: number, f: DetailField, value: ExcelJS.CellValue | undefined) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  for (let c = from; c <= to; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = solid(INPUT_FILL);
    cell.protection = { locked: false };
  }
  outline(ws, row, from, row, to, line(BOX_EDGE));
  const cell = ws.getCell(row, from);
  if (value !== null && value !== undefined && value !== "") cell.value = value;
  cell.font = font(11, INK);
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  if (f !== "requestDate") cell.numFmt = "@";
  return cell;
}

function hint(ws: ExcelJS.Worksheet, row: number, f: DetailField, text: string) {
  const [from, to] = DETAIL_SPANS[f];
  if (to > from) ws.mergeCells(row, from, row, to);
  Object.assign(ws.getCell(row, from), { value: text, font: font(8.5, HINT, { italic: true }), alignment: { vertical: "middle", indent: 1 } });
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

function buildInstructions(ws: ExcelJS.Worksheet, o: { today: string; company: string | null; lineRows: number }) {
  const L = 2, R = 7; // content in B:G
  [2.5, 5.5, 20, 15, 32, 13, 21, 2.5].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  letterhead(ws, {
    left: L,
    right: R,
    title: "Instructions",
    subtitle: [
      ...(o.company ? [run(`${o.company}   `, 9.5, BRAND_MID, { bold: true })] : []),
      run("How to complete and send the Sampling Request Form.", 9.5, MUTED),
    ],
  });
  let r = 6;
  const text = (t: string, size = 10.5, color = INK, more: Partial<ExcelJS.Font> = {}) => run(t, size, color, more);

  const section = (title: string) => {
    sectionBar(ws, r, L, R, title);
    r++;
    ws.getRow(r).height = 6;
    r++;
  };
  const para = (t: string) => {
    ws.mergeCells(r, L, r, R);
    Object.assign(ws.getCell(r, L), { value: t, font: font(10.5, INK), alignment: { vertical: "top", wrapText: true, indent: 1 } });
    ws.getRow(r).height = fitHeight(t, widthOf(ws, L, R) - 2, 10.5, 20);
    r++;
  };
  const gap = (h = 12) => {
    ws.getRow(r).height = h;
    r++;
  };

  section("1.  Quick start");
  const steps: [string, string][] = [
    ["Request details. ", "Enter the Date of Request, the Customer Name and your name under Requested By. Request Remarks are optional and apply to the whole request."],
    ["Colour Name first. ", "Select or enter the Colour Name. The corresponding Series Name is populated automatically, and so is the Colour Code."],
    ["Specification and quantity. ", "Select or type the Size, Thickness and Finish Type, and enter the Quantity in pieces. Use one line per colour and specification: the same colour in two sizes takes two lines."],
    ["Save and send. ", "Save the file as an Excel Workbook (.xlsx), for example \"Request - Customer - Date.xlsx\", and email it to the Sampling In-charge. Use a fresh copy of the form for each request."],
  ];
  steps.forEach(([lead, rest], i) => {
    Object.assign(ws.getCell(r, L), {
      value: i + 1,
      font: font(12, WHITE, { bold: true }),
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: "center" },
      border: { top: line(WHITE, "thick"), bottom: line(WHITE, "thick") },
    });
    ws.mergeCells(r, L + 1, r, R);
    Object.assign(ws.getCell(r, L + 1), {
      value: { richText: [text(lead, 10.5, INK, { bold: true }), text(rest)] },
      alignment: { vertical: "middle", wrapText: true, indent: 1 },
      fill: solid(i % 2 === 0 ? BAND : WHITE),
    });
    ws.getRow(r).height = Math.max(36, fitHeight(lead + rest, widthOf(ws, L + 1, R) - 2));
    r++;
  });
  gap(14);

  section("2.  Field guide");
  // Field B:C, Requirement D, What to enter E:F, Example G.
  const head: [string, number, number][] = [["Field", L, L + 1], ["Requirement", L + 2, L + 2], ["What to enter", L + 3, L + 4], ["Example", L + 5, L + 5]];
  for (const [h, from, to] of head) {
    if (to > from) ws.mergeCells(r, from, r, to);
    Object.assign(ws.getCell(r, from), { value: h, font: font(10, WHITE, { bold: true }), alignment: { vertical: "middle", indent: 1 } });
    for (let c = from; c <= to; c++) Object.assign(ws.getCell(r, c), { fill: solid(BRAND), border: box(BRAND_EDGE) });
  }
  ws.getRow(r).height = 22;
  r++;
  const fields: [string, string, string, string][] = [
    [DETAIL_FIELDS.requestDate.label, "Required", "The date of the request. Type it, or press Ctrl + ; for today.", "08-Dec-2026"],
    [DETAIL_FIELDS.customerName.label, "Required", "The customer or project name.", "Acme Kitchens"],
    [DETAIL_FIELDS.salesperson.label, "Required", "Your full name, spelt the same way on every form.", "Ravi Kumar"],
    [DETAIL_FIELDS.requestRemarks.label, "Optional", "Notes for the whole request, up to 1,000 characters.", "Needed by Friday"],
    ["Series", "Automatic", "Filled in from the Colour Name. Select it yourself only for a new colour that is not in the list.", "Aurora"],
    ["Colour Name", "Required", "Select from the list (A to Z), or type the exact colour name or code. A name used in more than one series is listed once for each series.", "Brilliant White"],
    ["Colour Code", "Automatic", "Filled in from the colour selected. Empty for colours without a code, and for a new colour.", "1003"],
    ["Size (inches)", "Required", "Select from the list, or type another size.", "5×10"],
    ["Thickness", "Required", "Select from the list, or type another thickness.", "20mm"],
    ["Finish Type", "Required", "Select from the list, or type another finish.", "Polish"],
    ["Quantity (pcs)", "Required", `A whole number of pieces, from 1 to ${MAX_LINE_QTY.toLocaleString("en-IN")}.`, "4"],
    ["Remarks", "Optional", "Notes for that line only, up to 500 characters.", "For the island top"],
  ];
  fields.forEach(([field, need, what, eg], i) => {
    const tone = need === "Required" ? RED : need === "Automatic" ? MUTED : need === "Recommended" ? BRAND_MID : BODY;
    const shade = solid(i % 2 === 1 ? BAND : WHITE);
    ws.mergeCells(r, L, r, L + 1);
    ws.mergeCells(r, L + 3, r, L + 4);
    const cells: [number, ExcelJS.CellValue, Partial<ExcelJS.Font>][] = [
      [L, field, font(10, INK, { bold: true })],
      [L + 2, need, font(10, tone, { bold: need === "Required" })],
      [L + 3, what, font(10, INK)],
      [L + 5, eg, font(10, MUTED, { italic: true })],
    ];
    for (const [c, v, f] of cells) Object.assign(ws.getCell(r, c), { value: v, font: f, alignment: { vertical: "middle", wrapText: true, indent: 1 } });
    for (let c = L; c <= R; c++) Object.assign(ws.getCell(r, c), { fill: shade, border: box(GRID) });
    ws.getRow(r).height = Math.max(fitHeight(what, widthOf(ws, L + 3, L + 4) - 2, 10, 20), fitHeight(eg, widthOf(ws, L + 5, L + 5) - 2, 10, 20));
    r++;
  });
  gap(14);

  ws.getRow(r - 1).addPageBreak();
  section("3.  Cell colours");
  const legend: [string, string, string, string][] = [
    [INPUT_FILL, BOX_EDGE, "Enter or select", "White boxes are the ones you fill in. Everything else on the form is locked."],
    [AUTO_FILL, GRID, "Filled automatically", "S.No, Series and Colour Code. The Series and Colour Code appear once a colour is selected."],
    [MISSING_FILL, "FFE5A39B", "Required value missing", "The line has data, but this box is still empty. Fill it in, or clear the whole line. The request details turn red too once lines are entered."],
    [NOT_LISTED_FILL, "FFE5BE7A", "Not in the list", "A colour, size, thickness or finish that is not in the list. That is allowed: the Sampling In-charge reviews it when the form is uploaded."],
  ];
  for (const [fill, rim, name, t] of legend) {
    Object.assign(ws.getCell(r, L), { fill: solid(fill), border: { top: line(rim), left: line(rim), bottom: line(rim), right: line(rim) } });
    Object.assign(ws.getCell(r, L + 1), { value: name, font: font(10, INK, { bold: true }), alignment: { vertical: "middle", indent: 1, wrapText: true } });
    ws.mergeCells(r, L + 2, r, R);
    Object.assign(ws.getCell(r, L + 2), { value: t, font: font(10, BODY), alignment: { vertical: "middle", wrapText: true, indent: 1 } });
    ws.getRow(r).height = Math.max(26, fitHeight(t, widthOf(ws, L + 2, R) - 2, 10));
    r++;
    ws.getRow(r).height = 4;
    r++;
  }
  gap(10);

  section("4.  A colour or specification that is not in the list");
  para("Type it in. Excel warns that the value does not match the list: click Yes to keep it. The box turns amber, and the Sampling In-charge reviews the value when the form is uploaded. For a new colour, select its Series yourself: it cannot fill in for a colour that is not in the list.");
  para("If a colour should be in the list but is missing, ask the Sampling In-charge for the latest form. It always carries the current colour list.");
  gap(14);

  section("5.  Adding or removing lines");
  para(`The form has ${o.lineRows} lines. Fill them from the top; empty lines are ignored. For more lines, right-click a cell inside the table, choose Insert, then Entire row: the new line keeps the dropdowns and checks. On an inserted line the Series and Colour Code do not fill in: select the Series yourself, or leave it, as the colour is still recognised on upload.`);
  para("To clear a line, select its Colour Name, hold Ctrl and select its boxes from Size to Remarks, then press Delete. The Series and Colour Code clear by themselves.");
  gap(14);

  section("6.  Before you send");
  for (const t of [
    "Date of Request, Customer Name and Requested By are filled in.",
    "Every line has a Colour Name, Size, Thickness, Finish Type and Quantity, and no red boxes remain.",
    "Any amber boxes are intended (a new colour or specification).",
    "The file is saved as .xlsx: not as a PDF, a photo or a screenshot.",
  ]) {
    Object.assign(ws.getCell(r, L), { value: "☐", font: font(13, BRAND), alignment: { vertical: "middle", horizontal: "center" } });
    ws.mergeCells(r, L + 1, r, R);
    Object.assign(ws.getCell(r, L + 1), { value: t, font: font(10.5, INK), alignment: { vertical: "middle", indent: 1 } });
    ws.getRow(r).height = 22;
    r++;
  }
  gap(14);
  ws.mergeCells(r, L, r, R);
  for (let c = L; c <= R; c++) edge(ws.getCell(r, c), "top", line(RULE));
  Object.assign(ws.getCell(r, L), {
    value: `Generated by the Sampling ERP on ${day(o.today)} with that day's colour list and options. Form version ${FORM_VERSION}.`,
    font: font(9, MUTED, { italic: true }),
    alignment: { vertical: "middle" },
  });
  ws.getRow(r).height = 22;

  ws.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    printArea: `A1:${letter(R + 1)}${r}`,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.25 },
  };
}

// ─────────────────────────────── Colour List ───────────────────────────────

/** Rows of the Colour List sheet: the table heading (frozen) and the first colour. */
const COLOUR_LIST = { note: 6, header: 7, first: 8 } as const;

function buildColourList(ws: ExcelJS.Worksheet, o: { colours: ColourRef[]; today: string; company: string | null }) {
  const L = 2, R = 6; // B:F
  [2.5, 10, 18, 17, 35, 17, 2.5].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const colours = o.colours;
  const seriesCount = new Set(colours.map((c) => c.seriesName)).size;
  const off = colours.filter((c) => c.status === "DISCONTINUED").length;
  letterhead(ws, {
    left: L,
    right: R,
    title: "Colour List",
    subtitle: [
      ...(o.company ? [run(`${o.company}   `, 9.5, BRAND_MID, { bold: true })] : []),
      run("All colours in the colour master, by series.", 9.5, MUTED),
    ],
    meta: { from: L + 3, lines: [`As of ${day(o.today)}`, `${colours.length} colours in ${seriesCount} series: ${colours.length - off} active, ${off} discontinued`] },
  });

  ws.mergeCells(COLOUR_LIST.note, L, COLOUR_LIST.note, R);
  Object.assign(ws.getCell(COLOUR_LIST.note, L), {
    value: "For reference. On the Request Form, select the Colour Name: its Series and Colour Code fill in by themselves. A dash (—) means the colour has no code.",
    font: font(9.5, BODY),
    alignment: { vertical: "middle", indent: 1, wrapText: true },
  });
  ws.getRow(COLOUR_LIST.note).height = 32;

  const head = ["S.No", "Series", "Colour Code", "Colour Name", "Status"];
  head.forEach((h, i) =>
    Object.assign(ws.getCell(COLOUR_LIST.header, L + i), {
      value: h,
      font: font(10, WHITE, { bold: true }),
      fill: solid(BRAND),
      alignment: { vertical: "middle", horizontal: i === 3 ? "left" : "center", indent: i === 3 ? 1 : 0 },
      border: box(BRAND_EDGE),
    }),
  );
  ws.getRow(COLOUR_LIST.header).height = 24;

  let shade = false;
  let prevSeries = "";
  colours.forEach((c, i) => {
    if (c.seriesName !== prevSeries) {
      shade = !shade;
      prevSeries = c.seriesName;
    }
    const r = COLOUR_LIST.first + i;
    const gone = c.status === "DISCONTINUED";
    const values: ExcelJS.CellValue[] = [i + 1, c.seriesName, c.code ?? "—", c.name, gone ? "Discontinued" : "Active"];
    values.forEach((v, j) =>
      Object.assign(ws.getCell(r, L + j), {
        value: v,
        font: font(10, j === 4 ? (gone ? DISCONTINUED_INK : ACTIVE_INK) : gone || j === 0 ? MUTED : INK, { bold: j === 3 && !gone }),
        fill: solid(shade ? WHITE : BAND),
        border: box(GRID),
        alignment: { vertical: "middle", horizontal: j === 3 ? "left" : "center", indent: j === 3 ? 1 : 0 },
      }),
    );
    ws.getRow(r).height = 19;
  });
  const last = COLOUR_LIST.first + colours.length - 1;
  for (let c = L; c <= R; c++) edge(ws.getCell(last, c), "bottom", line(BRAND));
  ws.autoFilter = { from: { row: COLOUR_LIST.header, column: L }, to: { row: COLOUR_LIST.header, column: R } };
  ws.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    printTitlesRow: `${COLOUR_LIST.header}:${COLOUR_LIST.header}`,
    printArea: `A1:${letter(R + 1)}${Math.max(last, COLOUR_LIST.header)}`,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.25 },
  };
}

// ── helpers ──

/**
 * The Colour Name dropdown: every colour, A to Z by name, so the colour can be picked
 * first and its Series filled in from it. A name used in more than one series is
 * listed once per series as "Name | Series | Code", so each entry is one colour.
 */
export function colourPickList(colours: ColourRef[]): { text: string; colour: ColourRef }[] {
  const perName = new Map<string, number>();
  for (const c of colours) perName.set(normKey(c.name), (perName.get(normKey(c.name)) ?? 0) + 1);
  return colours
    .map((c) => ({ colour: c, text: (perName.get(normKey(c.name)) ?? 0) > 1 ? colourLabel(c) : c.name }))
    .sort((a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: "base", numeric: true }));
}

/** Colours with each series in one block (series in first-seen order), then by code and name. */
function groupBySeries(colours: ColourRef[]): ColourRef[] {
  const order = new Map<string, number>();
  for (const c of colours) if (!order.has(c.seriesName)) order.set(c.seriesName, order.size);
  return [...colours].sort(
    (a, b) =>
      order.get(a.seriesName)! - order.get(b.seriesName)! ||
      Number(a.code === null) - Number(b.code === null) || // colours without a code last
      (a.code ?? "").localeCompare(b.code ?? "", undefined, { numeric: true }) ||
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

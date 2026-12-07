// Reads an uploaded Sampling Request workbook into RowInput rows.
//
// The headings and labels come from request-layout.ts, the same definition the
// Excel template is built from. Two shapes are read:
//   • the Request Form (the template): request details entered once at the top,
//     then the lines table. From version 3 each value is in the box BELOW its
//     label (like the web form); earlier forms have it in the cell to the RIGHT,
//     and are still read that way;
//   • a plain table where every row carries its own Request Date, Customer Name
//     and Salesperson columns (older forms, or several requests in one sheet).
// A request detail comes from its table column when the table has one,
// otherwise from the labelled box above the table.
//
// It checks the STRUCTURE only (right sheet, right headings). Field-level
// checks are done by validateRequestRows, which the preview and the server
// both run. Every row that has any data is returned — a row is never dropped
// here. Only rows that are completely empty (the form's blank rows) are left
// out, and they are counted.

import ExcelJS from "exceljs";
import { MAX_UPLOAD_ROWS } from "@/lib/domain/constants";
import { normKey } from "@/lib/domain/normalize";
import type { RowInput } from "@/lib/domain/request-rows";
import { cellDateRaw, cellText, findHeaderRow } from "./cells";
import { DETAIL_FIELDS, headerKey, headerOf, LABELS_ABOVE_MARKERS, REQUEST_SHEET_NAME, type DetailField, type LineColumnKey } from "./request-layout";

type Field =
  | "requestDate" | "customerName" | "salesperson" | "colour" | "series" | "code"
  | "size" | "thickness" | "finish" | "quantity" | "remarks";
type RequestField = "requestDate" | "customerName" | "salesperson";

/** The template's own heading first, then the other names seen in salespersons' sheets. */
const withHeading = (key: LineColumnKey, other: string[]) => Array.from(new Set([headerKey(key), ...other]));

const SYNONYMS: Record<Field, string[]> = {
  requestDate: [...DETAIL_FIELDS.requestDate.synonyms, "request dt"],
  customerName: DETAIL_FIELDS.customerName.synonyms,
  salesperson: DETAIL_FIELDS.salesperson.synonyms,
  colour: withHeading("colour", ["colour name", "color name", "colour", "color", "colour shade", "color shade"]),
  series: withHeading("series", ["series", "series name", "colour series", "color series"]),
  code: withHeading("code", ["colour code", "color code", "code"]),
  size: withHeading("size", ["size inches", "size", "size in inches", "size inch"]),
  thickness: withHeading("thickness", ["thickness", "thickness mm", "thk"]),
  finish: withHeading("finish", ["finish type", "finish", "surface finish"]),
  quantity: withHeading("quantity", ["quantity", "quantity pcs", "qty", "qty pcs", "no of pcs", "pcs"]),
  remarks: withHeading("remarks", ["remarks", "remark", "notes", "note", "comments"]),
};

const LINE_REQUIRED: Field[] = ["colour", "size", "thickness", "finish", "quantity"];
const REQUEST_REQUIRED: RequestField[] = ["requestDate", "customerName", "salesperson"];

const LABEL: Record<Field, string> = {
  requestDate: DETAIL_FIELDS.requestDate.label,
  customerName: DETAIL_FIELDS.customerName.label,
  salesperson: DETAIL_FIELDS.salesperson.label,
  colour: headerOf("colour"),
  series: headerOf("series"),
  code: "Colour Code",
  size: headerOf("size"),
  thickness: headerOf("thickness"),
  finish: headerOf("finish"),
  quantity: headerOf("quantity"),
  remarks: headerOf("remarks"),
};

export type ParsedRequestFile =
  | {
      ok: true;
      sheetName: string;
      /** "form": details entered once above the lines (the template) · "table": details on every row. */
      layout: "form" | "table";
      headerRow: number;
      rows: RowInput[];
      blankRowsSkipped: number;
      extraColumns: string[];
    }
  | { ok: false; error: string };

type Details = Map<DetailField, ExcelJS.CellValue>;

export async function parseRequestWorkbook(data: ArrayBuffer | Buffer): Promise<ParsedRequestFile> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as ArrayBuffer);
  } catch {
    return {
      ok: false,
      error: "This file could not be read as an Excel workbook (.xlsx). Old .xls files must be saved as .xlsx first.",
    };
  }

  // Prefer the template's sheet; otherwise the first visible sheet whose headings match.
  const isForm = (w: ExcelJS.Worksheet) => w.name.trim().toLowerCase() === REQUEST_SHEET_NAME.toLowerCase();
  const candidates = [...wb.worksheets.filter(isForm), ...wb.worksheets.filter((w) => !isForm(w) && w.state === "visible")];

  let closest: { columns: Field[]; details: RequestField[] } | null = null;
  const consider = (columns: Field[], details: RequestField[]) => {
    if (!closest || columns.length + details.length < closest.columns.length + closest.details.length) closest = { columns, details };
  };
  for (const ws of candidates) {
    const header = findHeaderRow(ws, SYNONYMS, LINE_REQUIRED);
    if (header.row < 0) continue;
    const details = readDetails(ws, header.row, labelsAbove(wb, ws));
    const missingDetails = REQUEST_REQUIRED.filter((f) => header.columns[f] == null && !details.has(f));
    if (header.missing.length > 0 || missingDetails.length > 0) {
      // Only a sheet that has some of the lines' headings is reported as "not in the format".
      if (header.missing.length < LINE_REQUIRED.length) consider(header.missing, missingDetails);
      continue;
    }
    return readRows(ws, header.row, header.columns, details);
  }
  const best = closest as { columns: Field[]; details: RequestField[] } | null;
  if (best) {
    const parts = [
      best.columns.length ? `Missing column(s): ${best.columns.map((f) => LABEL[f]).join(", ")}.` : "",
      best.details.length ? `Missing request detail(s): ${best.details.map((f) => LABEL[f]).join(", ")} (a labelled box above the lines, or a column).` : "",
    ].filter(Boolean);
    return {
      ok: false,
      error: `This sheet is not in the Sampling Request format. ${parts.join(" ")} Download the latest Request Form from the ERP and use it.`,
    };
  }
  return {
    ok: false,
    error: "No Sampling Request sheet was found in this workbook. Download the Request Form (Excel) from the ERP and use its 'Request Form' sheet.",
  };
}

/**
 * Whether the form puts each request detail's value BELOW its label (version 3
 * and later). The form carries a marker in three places, so it is still
 * recognised when one is lost (e.g. the hidden sheet dropped by another app).
 */
function labelsAbove(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): boolean {
  const marked = (v: unknown) => typeof v === "string" && LABELS_ABOVE_MARKERS.some((m) => v.includes(m));
  if (marked(wb.keywords) || marked(cellText(ws.getCell("A1").value))) return true;
  return wb.worksheets.some((w) => marked(cellText(w.getCell("Z1").value)));
}

/**
 * The request details above the lines table: a cell holding a known label, and
 * its value. In version 3 forms the value is the box below the label; otherwise
 * it is the next cell to the right (merged cells count as one), unless that cell
 * is itself a label, which means the values are below. A value cell is never
 * itself read as a label, so a customer called "Client" can't be mistaken for one.
 */
function readDetails(ws: ExcelJS.Worksheet, headerRow: number, above: boolean): Details {
  const found: Details = new Map();
  const valueCells = new Set<string>();
  for (let r = 1; r < headerRow; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= row.cellCount; c++) {
      const cell = row.getCell(c);
      if (valueCells.has(cell.master.address)) continue;
      const field = detailOf(normKey(cellText(cell.value)));
      if (!field) continue;
      const own = cell.master.address;
      let v = c + 1;
      while (v <= c + 16 && row.getCell(v).master.address === own) v++;
      const right = row.getCell(v).master;
      if (above || detailOf(normKey(cellText(right.value)))) {
        // The box directly below the label (its first column).
        const below = ws.getCell(r + 1, cell.master.col).master;
        valueCells.add(below.address);
        if (!found.has(field)) found.set(field, below.value);
        c = v - 1;
        continue;
      }
      if (!found.has(field)) found.set(field, right.value);
      while (row.getCell(v + 1).master.address === right.address && v + 1 <= c + 32) v++;
      c = v;
    }
  }
  return found;
}

function detailOf(key: string): DetailField | null {
  if (!key) return null;
  for (const f of Object.keys(DETAIL_FIELDS) as DetailField[]) if (DETAIL_FIELDS[f].synonyms.includes(key)) return f;
  return null;
}

function readRows(ws: ExcelJS.Worksheet, headerRow: number, columns: Partial<Record<Field, number>>, details: Details): ParsedRequestFile {
  const rows: RowInput[] = [];
  let blank = 0;
  const known = new Set(Object.values(columns));
  const extraColumns: string[] = [];
  ws.getRow(headerRow).eachCell((cell, col) => {
    const t = cellText(cell.value);
    if (t && !known.has(col) && !/^sr\.?\s*no\.?$|^s\.?\s*no\.?$|^#$/i.test(t)) extraColumns.push(t);
  });

  const get = (row: ExcelJS.Row, f: Field) => (columns[f] ? cellText(row.getCell(columns[f]!).value) : "");
  // A request detail: its column when the table has one, else the box above the table.
  const detail = (row: ExcelJS.Row, f: RequestField) => {
    const value = columns[f] ? row.getCell(columns[f]!).value : details.get(f);
    return f === "requestDate" ? cellDateRaw(value) : cellText(value);
  };
  const requestRemarks = cellText(details.get("requestRemarks"));
  const layout = REQUEST_REQUIRED.every((f) => columns[f] != null) ? "table" : "form";

  const last = ws.actualRowCount > 0 ? ws.rowCount : headerRow;
  if (last - headerRow > MAX_UPLOAD_ROWS) {
    // Count only rows with data before refusing — templates have many blank, validated rows.
    let withData = 0;
    for (let r = headerRow + 1; r <= last; r++) if (rowHasData(ws.getRow(r), columns)) withData++;
    if (withData > MAX_UPLOAD_ROWS) {
      return { ok: false, error: `The sheet has ${withData} filled rows; the limit per upload is ${MAX_UPLOAD_ROWS}. Split it into smaller files.` };
    }
  }

  for (let r = headerRow + 1; r <= last; r++) {
    const row = ws.getRow(r);
    if (!rowHasData(row, columns)) {
      blank++;
      continue;
    }
    rows.push({
      rowNumber: r,
      requestDate: detail(row, "requestDate"),
      customerName: detail(row, "customerName"),
      salesperson: detail(row, "salesperson"),
      colourText: get(row, "colour"),
      seriesText: get(row, "series") || undefined,
      codeText: get(row, "code") || undefined,
      colourId: null,
      size: get(row, "size"),
      thickness: get(row, "thickness"),
      finish: get(row, "finish"),
      quantity: get(row, "quantity"),
      remarks: get(row, "remarks"),
      ...(requestRemarks ? { requestRemarks } : {}),
    });
  }
  // Trailing blank rows of the template are not interesting; count only gaps between data rows.
  const lastData = rows.length ? rows[rows.length - 1].rowNumber : headerRow;
  const gaps = Math.max(0, lastData - headerRow - rows.length);
  return { ok: true, sheetName: ws.name, layout, headerRow, rows, blankRowsSkipped: gaps, extraColumns };
}

/** A row has data if any table column other than S.No is filled. */
function rowHasData(row: ExcelJS.Row, columns: Partial<Record<Field, number>>): boolean {
  for (const col of Object.values(columns)) {
    if (col && cellText(row.getCell(col as number).value) !== "") return true;
  }
  return false;
}

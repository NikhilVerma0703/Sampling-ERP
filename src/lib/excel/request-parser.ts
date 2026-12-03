// Reads an uploaded Sampling Request workbook into RowInput rows.
//
// It checks the STRUCTURE only (right sheet, right headings). Field-level
// checks are done by validateRequestRows, which the preview and the server
// both run. Every row that has any data is returned — a row is never dropped
// here. Only rows that are completely empty (the template's blank rows) are
// left out, and they are counted.

import ExcelJS from "exceljs";
import { MAX_UPLOAD_ROWS } from "@/lib/domain/constants";
import type { RowInput } from "@/lib/domain/request-rows";
import { cellDateRaw, cellText, findHeaderRow } from "./cells";
import { REQUEST_SHEET_NAME } from "./request-template";

type Field =
  | "requestDate" | "customerName" | "salesperson" | "colour" | "series" | "code"
  | "size" | "thickness" | "finish" | "quantity" | "remarks";

const SYNONYMS: Record<Field, string[]> = {
  requestDate: ["request date", "date of request", "date", "requested on", "request dt"],
  customerName: ["customer name", "customer", "client", "client name", "party name"],
  salesperson: ["salesperson", "sales person", "salesman", "sales executive", "sales rep", "requested by"],
  colour: ["colour name", "color name", "colour", "color", "colour shade", "color shade"],
  series: ["series", "colour series", "color series"],
  code: ["colour code", "color code", "code"],
  size: ["size inches", "size", "size in inches", "size inch"],
  thickness: ["thickness", "thickness mm", "thk"],
  finish: ["finish type", "finish", "surface finish"],
  quantity: ["quantity", "qty", "quantity pcs", "qty pcs", "no of pcs", "pcs"],
  remarks: ["remarks", "remark", "notes", "note", "comments"],
};

const REQUIRED: Field[] = ["requestDate", "customerName", "salesperson", "colour", "size", "thickness", "finish", "quantity"];

const LABEL: Record<Field, string> = {
  requestDate: "Request Date", customerName: "Customer Name", salesperson: "Salesperson", colour: "Colour Name",
  series: "Series", code: "Colour Code", size: "Size (inches)", thickness: "Thickness", finish: "Finish Type",
  quantity: "Quantity", remarks: "Remarks",
};

export type ParsedRequestFile =
  | { ok: true; sheetName: string; headerRow: number; rows: RowInput[]; blankRowsSkipped: number; extraColumns: string[] }
  | { ok: false; error: string };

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

  // Prefer the template's sheet; otherwise the first sheet whose headings match.
  const candidates = [
    ...wb.worksheets.filter((w) => w.name.trim().toLowerCase() === REQUEST_SHEET_NAME.toLowerCase()),
    ...wb.worksheets.filter((w) => w.name.trim().toLowerCase() !== REQUEST_SHEET_NAME.toLowerCase() && w.state === "visible"),
  ];
  let bestMissing: Field[] | null = null;
  for (const ws of candidates) {
    const header = findHeaderRow(ws, SYNONYMS, REQUIRED);
    if (header.missing.length > 0) {
      if (!bestMissing || header.missing.length < bestMissing.length) bestMissing = header.missing;
      continue;
    }
    return readRows(ws, header.row, header.columns);
  }
  if (bestMissing && bestMissing.length < REQUIRED.length) {
    return {
      ok: false,
      error: `This sheet is not in the Sampling Request format. Missing column(s): ${bestMissing.map((f) => LABEL[f]).join(", ")}. Download the latest template from the Request Form page.`,
    };
  }
  return {
    ok: false,
    error: "No Sampling Request sheet was found in this workbook. Download the template from the Request Form page and use its 'Request Form' sheet.",
  };
}

function readRows(ws: ExcelJS.Worksheet, headerRow: number, columns: Partial<Record<Field, number>>): ParsedRequestFile {
  const rows: RowInput[] = [];
  let blank = 0;
  const known = new Set(Object.values(columns));
  const extraColumns: string[] = [];
  ws.getRow(headerRow).eachCell((cell, col) => {
    const t = cellText(cell.value);
    if (t && !known.has(col) && !/^sr\.?\s*no\.?$|^s\.?\s*no\.?$|^#$/i.test(t)) extraColumns.push(t);
  });

  const get = (row: ExcelJS.Row, f: Field) => (columns[f] ? cellText(row.getCell(columns[f]!).value) : "");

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
      requestDate: columns.requestDate ? cellDateRaw(row.getCell(columns.requestDate).value) : "",
      customerName: get(row, "customerName"),
      salesperson: get(row, "salesperson"),
      colourText: get(row, "colour"),
      seriesText: get(row, "series") || undefined,
      codeText: get(row, "code") || undefined,
      colourId: null,
      size: get(row, "size"),
      thickness: get(row, "thickness"),
      finish: get(row, "finish"),
      quantity: get(row, "quantity"),
      remarks: get(row, "remarks"),
    });
  }
  // Trailing blank rows of the template are not interesting; count only gaps between data rows.
  const lastData = rows.length ? rows[rows.length - 1].rowNumber : headerRow;
  const gaps = Math.max(0, lastData - headerRow - rows.length);
  return { ok: true, sheetName: ws.name, headerRow, rows, blankRowsSkipped: gaps, extraColumns };
}

/** A row has data if any field other than Sr No is filled. */
function rowHasData(row: ExcelJS.Row, columns: Partial<Record<Field, number>>): boolean {
  for (const col of Object.values(columns)) {
    if (col && cellText(row.getCell(col as number).value) !== "") return true;
  }
  return false;
}

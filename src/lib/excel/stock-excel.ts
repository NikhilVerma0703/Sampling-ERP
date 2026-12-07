// Stock-entry Excel: a template for entering opening stock / additions in bulk,
// its parser, and the stock-balance export.

import ExcelJS from "exceljs";
import { colourLabel, type ColourRef } from "@/lib/domain/colours";
import { MAX_LINE_QTY, MAX_UPLOAD_ROWS } from "@/lib/domain/constants";
import type { StockRowInput } from "@/lib/domain/stock-rows";
import { cellText, findHeaderRow } from "./cells";

const BRAND = "FF0F4C5C";
export const STOCK_SHEET_NAME = "Stock Entry";

type Field = "colour" | "series" | "code" | "size" | "thickness" | "finish" | "quantity" | "remarks";
const SYNONYMS: Record<Field, string[]> = {
  colour: ["colour name", "color name", "colour", "color"],
  series: ["series name", "series", "colour series", "color series"],
  code: ["colour code", "color code", "code"],
  size: ["size inches", "size", "size in inches"],
  thickness: ["thickness", "thk"],
  finish: ["finish type", "finish"],
  quantity: ["quantity", "qty", "quantity pcs", "pcs", "stock", "quantity to add"],
  remarks: ["remarks", "notes"],
};

export async function buildStockTemplate(opts: { colours: ColourRef[]; sizes: string[]; thicknesses: string[]; finishes: string[] }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  const ws = wb.addWorksheet(STOCK_SHEET_NAME, { views: [{ state: "frozen", ySplit: 1 }] });
  const list = wb.addWorksheet("Colour List");
  const lists = wb.addWorksheet("Lists", { state: "hidden" });

  list.columns = [
    { header: "Series", width: 16 },
    { header: "Colour Code", width: 13 },
    { header: "Colour Name", width: 34 },
    { header: "Pick this in the form (Colour Name)", width: 48 },
  ];
  opts.colours.forEach((c) => list.addRow([c.seriesName, c.code ?? "", c.name, colourLabel(c)]));
  header(list.getRow(1));
  opts.sizes.forEach((v, i) => (lists.getCell(i + 2, 1).value = v));
  opts.thicknesses.forEach((v, i) => (lists.getCell(i + 2, 2).value = v));
  opts.finishes.forEach((v, i) => (lists.getCell(i + 2, 3).value = v));
  const seriesNames = [...new Set(opts.colours.map((c) => c.seriesName))];
  seriesNames.forEach((v, i) => (lists.getCell(i + 2, 4).value = v));

  ws.columns = [
    { header: "Series Name", width: 16 },
    { header: "Colour Name", width: 44 },
    { header: "Size (inches)", width: 13 },
    { header: "Thickness", width: 12 },
    { header: "Finish Type", width: 13 },
    { header: "Quantity", width: 10 },
    { header: "Remarks", width: 30 },
  ];
  header(ws.getRow(1));
  const end = Math.max(2, opts.colours.length + 1);
  for (let r = 2; r <= 501; r++) {
    ws.getCell(r, 1).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$D$2:$D$${Math.max(2, seriesNames.length + 1)}`], showErrorMessage: true, errorStyle: "warning", error: "Not a series in the colour master." };
    ws.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: [`'Colour List'!$D$2:$D$${end}`], showErrorMessage: true, errorStyle: "warning", error: "Not in the colour master. Add the colour in the ERP first." };
    ws.getCell(r, 3).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$A$2:$A$${opts.sizes.length + 1}`], showErrorMessage: true, errorStyle: "warning", error: "Not a standard size — click Yes to keep it." };
    ws.getCell(r, 4).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$B$2:$B$${opts.thicknesses.length + 1}`], showErrorMessage: true, errorStyle: "warning", error: "Not a standard thickness — click Yes to keep it." };
    ws.getCell(r, 5).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$C$2:$C$${opts.finishes.length + 1}`], showErrorMessage: true, errorStyle: "warning", error: "Not a standard finish — click Yes to keep it." };
    ws.getCell(r, 6).dataValidation = { type: "whole", operator: "between", allowBlank: true, formulae: [1, MAX_LINE_QTY], showErrorMessage: true, error: "Whole number of pieces" };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function parseStockWorkbook(data: Buffer): Promise<{ ok: true; rows: StockRowInput[] } | { ok: false; error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    return { ok: false, error: "This file could not be read as an Excel workbook (.xlsx)." };
  }
  const sheets = [...wb.worksheets].sort((a, b) => Number(b.name === STOCK_SHEET_NAME) - Number(a.name === STOCK_SHEET_NAME));
  for (const ws of sheets) {
    const h = findHeaderRow(ws, SYNONYMS, ["colour", "size", "thickness", "finish", "quantity"]);
    if (h.missing.length) continue;
    const rows: StockRowInput[] = [];
    const get = (row: ExcelJS.Row, f: Field) => (h.columns[f] ? cellText(row.getCell(h.columns[f]!).value) : "");
    for (let r = h.row + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const vals = (Object.keys(SYNONYMS) as Field[]).map((f) => get(row, f));
      if (vals.every((v) => v === "")) continue;
      const series = get(row, "series");
      const code = get(row, "code");
      let colourText = get(row, "colour");
      // Sheets with separate Series / Code columns: build the unified label.
      if (colourText && !colourText.includes("|") && (series || code)) colourText = [colourText, series, code].filter(Boolean).join(" | ");
      rows.push({
        rowNumber: r,
        seriesText: series || undefined,
        colourText,
        size: get(row, "size"),
        thickness: get(row, "thickness"),
        finish: get(row, "finish"),
        quantity: get(row, "quantity"),
        remarks: get(row, "remarks"),
      });
      if (rows.length > MAX_UPLOAD_ROWS) return { ok: false, error: `More than ${MAX_UPLOAD_ROWS} rows — split the file.` };
    }
    return { ok: true, rows };
  }
  return { ok: false, error: "No sheet with the columns Colour Name, Size, Thickness, Finish Type and Quantity was found. Use the stock template." };
}

const GRID: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD0D5DB" } },
  left: { style: "thin", color: { argb: "FFD0D5DB" } },
  bottom: { style: "thin", color: { argb: "FFD0D5DB" } },
  right: { style: "thin", color: { argb: "FFD0D5DB" } },
};

/**
 * Generic "table to xlsx" used by the exports: the header on row 1 (frozen,
 * with filter buttons), then one row per record, every cell ruled, numbers
 * right-aligned, dates centred, and an A4 landscape print setup.
 */
export async function tableToXlsx(
  sheetName: string,
  columns: { header: string; width?: number; numFmt?: string; align?: "left" | "center" | "right" }[],
  rows: (string | number | Date | null)[][],
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  const ws = wb.addWorksheet(sheetName.slice(0, 31), {
    views: [{ state: "frozen", ySplit: 1 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1", margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } },
  });
  ws.headerFooter.oddFooter = `&L${sheetName}&RPage &P of &N`;
  ws.columns = columns.map((c) => ({ header: c.header, width: c.width ?? 16, style: c.numFmt ? { numFmt: c.numFmt } : undefined }));
  rows.forEach((r) => ws.addRow(r));
  header(ws.getRow(1));
  ws.getRow(1).eachCell((c) => (c.border = GRID));
  for (let i = 2; i <= rows.length + 1; i++) {
    const row = ws.getRow(i);
    columns.forEach((col, ci) => {
      const cell = row.getCell(ci + 1);
      cell.border = GRID;
      cell.alignment = { vertical: "middle", horizontal: col.align ?? "left" };
    });
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function header(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  row.height = 20;
}

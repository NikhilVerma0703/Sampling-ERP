// Test helpers for the Sampling Request Form: fill the generated form the way a
// salesperson types into its boxes, fill a form of the earlier layout (version
// 2, values to the right of the labels), or build a plain table (details on
// every row) like older forms and combined files.
import ExcelJS from "exceljs";
import { colOf, DETAIL_SPANS, FORM, REQUEST_SHEET_NAME } from "@/lib/excel/request-layout";

export type FilledLine = [series: string | null, colour: string | null, size: string | null, thickness: string | null, finish: string | null, qty: number | string | null, remarks?: string | null];

export type FilledForm = {
  requestDate?: Date | string | null;
  customerName?: string | null;
  salesperson?: string | null;
  remarks?: string | null;
  /** null = leave that line row empty (a gap). */
  lines: (FilledLine | null)[];
};

/**
 * @param opts.seriesFromFormula  write each line's Series as the result of the form's own Series
 *   formula (as Excel saves it once a Colour Name is picked), instead of typing over the formula.
 */
export async function fillRequestForm(template: Buffer | ArrayBuffer, f: FilledForm, opts: { seriesFromFormula?: boolean } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as ArrayBuffer);
  const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
  const set = (row: number, col: number, v: unknown) => {
    if (v !== null && v !== undefined) ws.getCell(row, col).value = v as ExcelJS.CellValue;
  };
  // Each request detail's box is below its label.
  set(FORM.detailInputs, DETAIL_SPANS.requestDate[0], f.requestDate);
  set(FORM.detailInputs, DETAIL_SPANS.customerName[0], f.customerName);
  set(FORM.detailInputs, DETAIL_SPANS.salesperson[0], f.salesperson);
  set(FORM.remarksInput, DETAIL_SPANS.requestRemarks[0], f.remarks);
  const cols = [colOf("series"), colOf("colour"), colOf("size"), colOf("thickness"), colOf("finish"), colOf("quantity"), colOf("remarks")];
  f.lines.forEach((line, i) =>
    line?.forEach((v, c) => {
      const cell = ws.getCell(FORM.firstLine + i, cols[c]);
      const formula = (cell.value as { formula?: string } | null)?.formula;
      if (c === 0 && opts.seriesFromFormula && formula) cell.value = { formula, result: v ?? "" };
      else set(FORM.firstLine + i, cols[c], v);
    }),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Fills a version 2 form (handed out before the redesign; tests/fixtures/request-form-v2.xlsx)
 * at its fixed cells: Request Date C5, Salesperson F5, Customer Name C6, Request Remarks C7,
 * and the lines from row 11 in columns B (Series) to H (Remarks).
 */
export async function fillV2Form(template: Buffer | ArrayBuffer, f: FilledForm): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as ArrayBuffer);
  const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
  const set = (address: string, v: unknown) => {
    if (v !== null && v !== undefined) ws.getCell(address).value = v as ExcelJS.CellValue;
  };
  set("C5", f.requestDate);
  set("F5", f.salesperson);
  set("C6", f.customerName);
  set("C7", f.remarks);
  f.lines.forEach((line, i) => line?.forEach((v, c) => set(`${"BCDEFGH"[c]}${11 + i}`, v)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Fills a version 3.0 form (the first version 3 design, handed out until form
 * version 3.1; tests/fixtures/request-form-v3.0.xlsx) at its fixed cells:
 * Date of Request B7, Customer Name E7, Salesperson I7, Request Remarks B10,
 * and the lines from row 17 in columns C (Series) to J (Remarks), skipping the
 * Colour Code column E.
 */
export async function fillV30Form(template: Buffer | ArrayBuffer, f: FilledForm): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as ArrayBuffer);
  const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
  const set = (address: string, v: unknown) => {
    if (v !== null && v !== undefined) ws.getCell(address).value = v as ExcelJS.CellValue;
  };
  set("B7", f.requestDate);
  set("E7", f.customerName);
  set("I7", f.salesperson);
  set("B10", f.remarks);
  f.lines.forEach((line, i) => line?.forEach((v, c) => set(`${"CDFGHIJ"[c]}${17 + i}`, v)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A plain sheet: Request Date | Customer Name | Salesperson | Colour Name | Size | Thickness | Finish Type | Quantity | Remarks. */
export async function flatRequestSheet(rows: (string | number | Date | null)[][], sheetName = "Requests"): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(["Request Date", "Customer Name", "Salesperson", "Colour Name", "Size (inches)", "Thickness", "Finish Type", "Quantity", "Remarks"]);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const xlsxFile = (buf: Buffer, name = "requests.xlsx") =>
  new File([new Uint8Array(buf)], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });

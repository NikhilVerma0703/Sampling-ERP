// Test helpers for the Sampling Request Form: fill the generated form the way a
// salesperson types into its white boxes, or build a plain table (details on
// every row) like older forms and combined files.
import ExcelJS from "exceljs";
import { colOf, FORM, REQUEST_SHEET_NAME } from "@/lib/excel/request-layout";

export type FilledLine = [series: string | null, colour: string | null, size: string | null, thickness: string | null, finish: string | null, qty: number | string | null, remarks?: string | null];

export type FilledForm = {
  requestDate?: Date | string | null;
  customerName?: string | null;
  salesperson?: string | null;
  remarks?: string | null;
  /** null = leave that line row empty (a gap). */
  lines: (FilledLine | null)[];
};

export async function fillRequestForm(template: Buffer | ArrayBuffer, f: FilledForm): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as ArrayBuffer);
  const ws = wb.getWorksheet(REQUEST_SHEET_NAME)!;
  const set = (row: number, col: number, v: unknown) => {
    if (v !== null && v !== undefined) ws.getCell(row, col).value = v as ExcelJS.CellValue;
  };
  set(FORM.dateRow, 3, f.requestDate);
  set(FORM.dateRow, 6, f.salesperson);
  set(FORM.customerRow, 3, f.customerName);
  set(FORM.remarksRow, 3, f.remarks);
  const cols = [colOf("series"), colOf("colour"), colOf("size"), colOf("thickness"), colOf("finish"), colOf("quantity"), colOf("remarks")];
  f.lines.forEach((line, i) => line?.forEach((v, c) => set(FORM.firstLine + i, cols[c], v)));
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

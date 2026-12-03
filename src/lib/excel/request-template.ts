// The standard Sampling Request Form as an Excel workbook. Salespersons fill it
// and email it back; the Request Upload screen reads exactly this layout.
//
// Sheets:
//   "Request Form"  one row per colour/specification, with dropdowns and validation
//   "Colour List"   the colour master (Series → Code → Name) for reference; feeds the Colour dropdown
//   "Instructions"  how to fill it
//   "Lists"         hidden: size / thickness / finish options for the dropdowns
//
// Dropdowns for Colour, Size, Thickness and Finish use the "warning" error style,
// so an "Other" value (a new size, a new colour) can still be typed — the upload
// screen then flags it for the In-charge to confirm.

import ExcelJS from "exceljs";
import { colourLabel, type ColourRef } from "@/lib/domain/colours";
import { MAX_LINE_QTY } from "@/lib/domain/constants";
import { isoToDbDate } from "@/lib/domain/dates";

export const REQUEST_SHEET_NAME = "Request Form";
export const TEMPLATE_MARKER = "SAMPLING_REQUEST_TEMPLATE_V1";

export const REQUEST_COLUMNS = [
  { key: "sr", header: "Sr No", width: 7 },
  { key: "requestDate", header: "Request Date", width: 14 },
  { key: "customerName", header: "Customer Name", width: 26 },
  { key: "salesperson", header: "Salesperson", width: 20 },
  { key: "colour", header: "Colour Name", width: 44 },
  { key: "size", header: "Size (inches)", width: 13 },
  { key: "thickness", header: "Thickness", width: 12 },
  { key: "finish", header: "Finish Type", width: 13 },
  { key: "quantity", header: "Quantity", width: 10 },
  { key: "remarks", header: "Remarks", width: 30 },
] as const;

const HEADER_ROW = 4;
const BRAND = "FF0F4C5C";

export type TemplateRow = {
  requestDate: string;
  customerName: string;
  salesperson: string;
  colour: string;
  size: string;
  thickness: string;
  finish: string;
  quantity: number | null;
  remarks?: string | null;
};

export type TemplateOptions = {
  colours: ColourRef[];
  sizes: string[];
  thicknesses: string[];
  finishes: string[];
  /** Pre-filled rows (e.g. a request entered in the app, exported back to Excel). */
  rows?: TemplateRow[];
  /** Number of empty, validated rows to provide. */
  blankRows?: number;
};

export async function buildRequestTemplate(opts: TemplateOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  wb.created = new Date();

  const form = wb.addWorksheet(REQUEST_SHEET_NAME, {
    views: [{ state: "frozen", ySplit: HEADER_ROW, xSplit: 0 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const colourSheet = wb.addWorksheet("Colour List", { views: [{ state: "frozen", ySplit: 1 }] });
  const help = wb.addWorksheet("Instructions");
  const lists = wb.addWorksheet("Lists", { state: "hidden" });

  // ── Hidden option lists ──
  lists.getCell("A1").value = "Size";
  lists.getCell("B1").value = "Thickness";
  lists.getCell("C1").value = "Finish";
  lists.getCell("Z1").value = TEMPLATE_MARKER;
  opts.sizes.forEach((v, i) => (lists.getCell(i + 2, 1).value = v));
  opts.thicknesses.forEach((v, i) => (lists.getCell(i + 2, 2).value = v));
  opts.finishes.forEach((v, i) => (lists.getCell(i + 2, 3).value = v));

  // ── Colour List (visible reference, sorted Series → Code → Name) ──
  const colours = [...opts.colours].sort(
    (a, b) =>
      a.seriesName.localeCompare(b.seriesName) ||
      (a.code ?? "~").localeCompare(b.code ?? "~", undefined, { numeric: true }) ||
      a.name.localeCompare(b.name),
  );
  colourSheet.columns = [
    { header: "Series", key: "series", width: 16 },
    { header: "Colour Code", key: "code", width: 13 },
    { header: "Colour Name", key: "name", width: 34 },
    { header: "Pick this in the form (Colour Name)", key: "label", width: 48 },
  ];
  styleHeader(colourSheet.getRow(1));
  for (const c of colours) {
    colourSheet.addRow({ series: c.seriesName, code: c.code ?? "", name: c.name, label: colourLabel(c) });
  }
  colourSheet.autoFilter = { from: "A1", to: "D1" };
  const colourEnd = Math.max(2, colours.length + 1);

  // ── Request Form ──
  form.mergeCells(1, 1, 1, REQUEST_COLUMNS.length);
  const title = form.getCell(1, 1);
  title.value = "SAMPLING REQUEST FORM";
  title.font = { bold: true, size: 16, color: { argb: BRAND } };
  form.mergeCells(2, 1, 2, REQUEST_COLUMNS.length);
  const sub = form.getCell(2, 1);
  sub.value =
    "One row per colour + specification. Repeat Request Date, Customer Name and Salesperson on every row. " +
    "Pick colours from the dropdown (see the Colour List sheet). Email the completed file to the Sampling In-charge.";
  sub.font = { italic: true, size: 9, color: { argb: "FF555555" } };
  sub.alignment = { wrapText: true, vertical: "top" };
  form.getRow(2).height = 28;

  REQUEST_COLUMNS.forEach((c, i) => {
    form.getColumn(i + 1).width = c.width;
    form.getCell(HEADER_ROW, i + 1).value = c.header;
  });
  styleHeader(form.getRow(HEADER_ROW));
  form.getRow(HEADER_ROW).height = 22;

  const filled = opts.rows ?? [];
  const blank = opts.blankRows ?? 300;
  const lastRow = HEADER_ROW + filled.length + blank;

  for (let r = HEADER_ROW + 1; r <= lastRow; r++) {
    const row = form.getRow(r);
    const data = filled[r - HEADER_ROW - 1];
    row.getCell(1).value = r - HEADER_ROW;
    row.getCell(1).font = { color: { argb: "FF888888" } };
    if (data) {
      row.getCell(2).value = isoToDbDate(data.requestDate);
      row.getCell(3).value = data.customerName;
      row.getCell(4).value = data.salesperson;
      row.getCell(5).value = data.colour;
      row.getCell(6).value = data.size;
      row.getCell(7).value = data.thickness;
      row.getCell(8).value = data.finish;
      row.getCell(9).value = data.quantity;
      row.getCell(10).value = data.remarks ?? "";
    }
    row.getCell(2).numFmt = "dd-mmm-yyyy";
    row.getCell(9).numFmt = "0";

    row.getCell(2).dataValidation = {
      type: "date",
      operator: "between",
      allowBlank: true,
      formulae: [new Date(Date.UTC(2020, 0, 1)), new Date(Date.UTC(2100, 0, 1))],
      showErrorMessage: true,
      errorTitle: "Request Date",
      error: "Enter a date, e.g. 03-Dec-2026",
    };
    row.getCell(5).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`'Colour List'!$D$2:$D$${colourEnd}`],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Colour not in the list",
      error:
        "This colour is not in the colour master. For a NEW colour write:  Colour Name | Series | Code (code optional). Click Yes to keep it.",
    };
    listValidation(row.getCell(6), `Lists!$A$2:$A$${opts.sizes.length + 1}`, "Size", "Not a standard size. Click Yes to keep your own size (e.g. 12x24).");
    listValidation(row.getCell(7), `Lists!$B$2:$B$${opts.thicknesses.length + 1}`, "Thickness", "Not a standard thickness. Click Yes to keep it (e.g. 15mm).");
    listValidation(row.getCell(8), `Lists!$C$2:$C$${opts.finishes.length + 1}`, "Finish Type", "Not a standard finish. Click Yes to keep it.");
    row.getCell(9).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [1, MAX_LINE_QTY],
      showErrorMessage: true,
      errorTitle: "Quantity",
      error: `Enter a whole number from 1 to ${MAX_LINE_QTY}`,
    };
    for (let c = 1; c <= REQUEST_COLUMNS.length; c++) {
      row.getCell(c).border = thinBorder;
    }
  }

  // ── Instructions ──
  help.getColumn(1).width = 110;
  const lines = [
    ["SAMPLING REQUEST FORM — HOW TO FILL", true],
    ["", false],
    ["1. Use the 'Request Form' sheet. Each row is ONE colour with ONE specification (size, thickness, finish, quantity).", false],
    ["2. Write Request Date, Customer Name and Salesperson on EVERY row of your request.", false],
    ["3. Colour Name: pick from the dropdown. It shows  Colour Name | Series | Code  so colours with similar names are not confused.", false],
    ["   You can also type just the colour code (e.g. 3044) or the exact colour name.", false],
    ["4. Need the same colour in two sizes/finishes? Add two rows with the same colour.", false],
    ["5. Size / Thickness / Finish: pick from the dropdown, or type your own value if you need something else (Excel will ask — click Yes).", false],
    ["6. New colour not in the list? Type:  Colour Name | Series | Code   (the code is optional), e.g.  Aurora Mist | Aurora", false],
    ["7. Quantity: whole number of pieces.", false],
    ["8. Do not rename the column headings or the 'Request Form' sheet. Save as .xlsx and email it to the Sampling In-charge.", false],
  ] as const;
  lines.forEach(([text, bold], i) => {
    const cell = help.getCell(i + 1, 1);
    cell.value = text;
    cell.font = bold ? { bold: true, size: 14, color: { argb: BRAND } } : { size: 11 };
    cell.alignment = { wrapText: true };
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD9DEE3" } },
  left: { style: "thin", color: { argb: "FFD9DEE3" } },
  bottom: { style: "thin", color: { argb: "FFD9DEE3" } },
  right: { style: "thin", color: { argb: "FFD9DEE3" } },
};

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = thinBorder;
  });
}

function listValidation(cell: ExcelJS.Cell, range: string, title: string, error: string) {
  cell.dataValidation = {
    type: "list",
    allowBlank: true,
    formulae: [range],
    showErrorMessage: true,
    errorStyle: "warning",
    errorTitle: title,
    error,
  };
}

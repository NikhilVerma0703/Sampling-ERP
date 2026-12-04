// Excel export of an MIS report: the table (with the applied filters above
// it, a totals row and Excel's own filter buttons) and a Notes sheet that
// explains how each figure is counted.

import ExcelJS from "exceljs";
import { isoToDbDate } from "@/lib/domain/dates";
import type { ReportColumn, ReportRow } from "@/lib/domain/report-table";

const BRAND = "FF0F4C5C";

export type ReportExport = {
  title: string;
  generatedAt: string;
  filters: string[];
  summary: { label: string; value: string; hint?: string }[];
  columns: ReportColumn[];
  rows: ReportRow[];
  totals: ReportRow | null;
  notes: string[];
};

const NUM_FMT: Record<ReportColumn["kind"], string | undefined> = {
  qty: "#,##0",
  int: "#,##0",
  pct: '0.0"%"',
  date: "dd-mmm-yyyy",
  text: undefined,
};

function cellValue(v: ReportRow[string], c: ReportColumn) {
  if (v == null || v === "") return null;
  if (c.kind === "date") return isoToDbDate(String(v));
  if (c.kind === "text") return String(v);
  return Number(v);
}

export async function reportToXlsx(r: ReportExport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sampling ERP";
  const ws = wb.addWorksheet("Report");

  ws.addRow([r.title]).font = { bold: true, size: 14, color: { argb: BRAND } };
  ws.addRow([`Generated ${r.generatedAt}`]).font = { italic: true, color: { argb: "FF666666" } };
  for (const f of r.filters) ws.addRow([f]);
  ws.addRow([r.summary.map((s) => `${s.label}: ${s.value}`).join("   ·   ")]).font = { color: { argb: "FF444444" } };
  ws.addRow([]);

  const headerRow = ws.addRow(r.columns.map((c) => c.label));
  const headerAt = headerRow.number;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  headerRow.height = 30;

  for (const row of r.rows) ws.addRow(r.columns.map((c) => cellValue(row[c.key], c)));
  if (r.totals) {
    const t = ws.addRow(r.columns.map((c, i) => (i === 0 ? "Total" : c.total ? cellValue(r.totals![c.key], c) : null)));
    t.font = { bold: true };
    t.eachCell((cell) => (cell.border = { top: { style: "thin", color: { argb: "FF999999" } } }));
  }

  r.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.max(c.width ?? 12, 6);
    if (NUM_FMT[c.kind]) col.numFmt = NUM_FMT[c.kind]!;
  });
  // Title lines are plain text, not formatted as the first column's numbers.
  for (let i = 1; i < headerAt; i++) ws.getCell(i, 1).numFmt = "@";
  ws.views = [{ state: "frozen", ySplit: headerAt }];
  ws.autoFilter = { from: { row: headerAt, column: 1 }, to: { row: headerAt, column: r.columns.length } };

  const notes = wb.addWorksheet("Notes");
  notes.columns = [{ width: 28 }, { width: 100 }];
  notes.addRow([r.title]).font = { bold: true, size: 13 };
  notes.addRow([]);
  notes.addRow(["How the figures are counted"]).font = { bold: true };
  for (const n of r.notes) notes.addRow(["", n]);
  notes.addRow([]);
  notes.addRow(["Columns"]).font = { bold: true };
  for (const c of r.columns.filter((c) => c.hint)) notes.addRow([c.label, c.hint]);
  notes.getColumn(2).alignment = { wrapText: true, vertical: "top" };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

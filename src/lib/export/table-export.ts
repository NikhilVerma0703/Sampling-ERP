// One table definition → Download Excel (.xlsx) or Download PDF (?format=pdf).
// Both files hold exactly the same rows and columns, in the same order: the
// records the screen's applied filters (and sort) select, across all pages.

import { NextResponse } from "next/server";
import { dbDateToIso, todayIso } from "@/lib/domain/dates";
import type { ReportColumn, ReportColumnKind, ReportRow } from "@/lib/domain/report-table";
import { tableToXlsx } from "@/lib/excel/stock-excel";
import { reportToPdf } from "@/lib/pdf/report-pdf";
import { nowIst } from "@/lib/server/mis/export";

export type ExportCell = string | number | Date | null | undefined;

export type ExportColumn = {
  header: string;
  /** Excel width in characters; also the column's share of the PDF page width. */
  width?: number;
  numFmt?: string;
  /** How the PDF shows and aligns the cell. Defaults from numFmt: "#,##0" → qty, a date format → date, otherwise text. */
  kind?: ReportColumnKind;
};

export type ExportTable = {
  /** Shown as the PDF title; also the Excel sheet name. */
  title: string;
  /** File name without date or extension, e.g. "Sample-Requests". */
  fileBase: string;
  /** The applied filters in words (PDF header). */
  filters: string[];
  /** A few totals (PDF header). */
  summary: { label: string; value: string }[];
  columns: ExportColumn[];
  rows: ExportCell[][];
};

export const QTY = "#,##0";
export const DAY = "dd-mmm-yyyy";

function kindOf(c: ExportColumn): ReportColumnKind {
  if (c.kind) return c.kind;
  if (c.numFmt && /y/.test(c.numFmt)) return "date";
  if (c.numFmt && /0/.test(c.numFmt)) return "qty";
  return "text";
}

/** Responds with the .xlsx, or with the PDF when the URL has ?format=pdf. */
export async function exportTable(url: URL, t: ExportTable): Promise<NextResponse> {
  const name = `${t.fileBase}-${todayIso()}`;
  if (url.searchParams.get("format") === "pdf") {
    const columns: ReportColumn[] = t.columns.map((c, i) => ({ key: `c${i}`, label: c.header, kind: kindOf(c), width: c.width ?? 12 }));
    const rows: ReportRow[] = t.rows.map((r) =>
      Object.fromEntries(
        columns.map((c, i) => {
          const v = r[i];
          return [c.key, v == null || v === "" ? null : v instanceof Date ? dbDateToIso(v) : v];
        }),
      ),
    );
    const bytes = await reportToPdf({
      title: t.title,
      generatedAt: nowIst(),
      filters: t.filters,
      summary: t.summary,
      columns,
      rows,
      totals: null,
      notes: [],
    });
    return new NextResponse(new Uint8Array(bytes), {
      headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "no-store" },
    });
  }
  const buf = await tableToXlsx(
    t.title,
    t.columns.map((c) => ({ header: c.header, width: c.width, numFmt: c.numFmt, align: kindOf(c) === "text" ? undefined : kindOf(c) === "date" ? "center" : "right" })),
    t.rows.map((r) => r.map((v) => v ?? null)),
  );
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}

/** "Live Status: Pending · Requested By: Ravi Kumar", or the given text when no filter is applied. */
export function filtersLine(parts: (string | false | null | undefined)[], none: string): string[] {
  const set = parts.filter(Boolean) as string[];
  return [set.length ? `Filters: ${set.join(" · ")}` : none];
}

export const pcs = (n: number) => `${n.toLocaleString("en-IN")} pcs`;

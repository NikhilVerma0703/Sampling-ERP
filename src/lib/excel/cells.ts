// Safe reading of exceljs cell values. A cell can hold a string, number, Date,
// boolean, rich text, a hyperlink, a formula with a cached result, or an error.
// Everything is turned into a plain string (or kept as Date / number where the
// caller needs it for dates and quantities).

import type ExcelJS from "exceljs";
import { normKey } from "@/lib/domain/normalize";

export type CellScalar = string | number | Date | null;

export function cellScalar(value: ExcelJS.CellValue | undefined): CellScalar {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") return value;
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "object") {
    const v = value as unknown as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as { text: string }[]).map((r) => r.text).join("");
    }
    if ("result" in v) return cellScalar(v.result as ExcelJS.CellValue);
    if ("formula" in v || "sharedFormula" in v) return null; // formula never calculated
    if (typeof v.text === "string") return v.text; // hyperlink
    if ("error" in v) return null;
  }
  return String(value);
}

export function cellText(value: ExcelJS.CellValue | undefined): string {
  const s = cellScalar(value);
  if (s == null) return "";
  if (s instanceof Date) return s.toISOString().slice(0, 10);
  if (typeof s === "number") return String(s);
  return s.replace(/\s+/g, " ").trim();
}

/** Value to feed the date parser: keeps Date and serial numbers as they are. */
export function cellDateRaw(value: ExcelJS.CellValue | undefined): string {
  const s = cellScalar(value);
  if (s == null) return "";
  if (s instanceof Date) {
    return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, "0")}-${String(s.getUTCDate()).padStart(2, "0")}`;
  }
  return String(s).trim();
}

/** Finds a header row: the first row (within the first `scan` rows) where every required column is found. */
export function findHeaderRow<K extends string>(
  ws: ExcelJS.Worksheet,
  synonyms: Record<K, string[]>,
  required: NoInfer<K>[],
  scan = 20,
): { row: number; columns: Partial<Record<K, number>>; missing: K[] } {
  let best: { row: number; columns: Partial<Record<K, number>>; missing: K[] } = {
    row: -1,
    columns: {},
    missing: required,
  };
  const max = Math.min(ws.rowCount, scan);
  for (let r = 1; r <= max; r++) {
    const row = ws.getRow(r);
    const columns: Partial<Record<K, number>> = {};
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const key = normKey(cellText(cell.value));
      if (!key) return;
      for (const field of Object.keys(synonyms) as K[]) {
        if (columns[field] == null && synonyms[field].includes(key)) columns[field] = col;
      }
    });
    const missing = required.filter((f) => columns[f] == null);
    if (missing.length < best.missing.length) best = { row: r, columns, missing };
    if (missing.length === 0) return best;
  }
  return best;
}

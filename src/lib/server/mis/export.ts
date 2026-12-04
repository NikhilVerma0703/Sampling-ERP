// Assembles an MIS report export (Excel or PDF) from the URL: the same
// filters, report options, search and sort as the screen.

import { todayIso } from "@/lib/domain/dates";
import { describeFilters, parseMisFilters } from "@/lib/domain/mis";
import { MIS_REPORTS, optionValue, type ReportKey } from "@/lib/domain/mis-reports";
import { cleanText } from "@/lib/domain/normalize";
import { applyTableQuery, parseSort, totalsOf } from "@/lib/domain/report-table";
import type { ReportExport } from "@/lib/excel/report-excel";
import { loadReport } from "./reports";
import { filterNames } from "./scope";

/** "04 Dec 2026, 11:05 AM IST" — exports are stamped in India time. */
export function nowIst(): string {
  const d = new Date(Date.now() + 330 * 60 * 1000);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  const h = d.getUTCHours();
  return `${String(d.getUTCDate()).padStart(2, "0")} ${mon} ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} IST`;
}

export async function buildReportExport(key: ReportKey, get: (k: string) => string | undefined): Promise<ReportExport> {
  const meta = MIS_REPORTS[key];
  const f = parseMisFilters(get, todayIso());
  const opts = Object.fromEntries((meta.options ?? []).map((o) => [o.key, optionValue(meta, o.key, get(o.key))]));
  const [data, names] = await Promise.all([loadReport(key, f, opts), filterNames(f)]);

  const sort = parseSort(meta.columns, get("sort"), get("dir"), meta.defaultSort);
  const q = cleanText(get("q") ?? "").slice(0, 100);
  const rows = applyTableQuery(data.rows, meta.columns, q, sort);

  const filters = describeFilters(f, names);
  for (const o of meta.options ?? []) filters.push(`${o.label}: ${o.choices.find((c) => c.value === opts[o.key])?.label}`);
  if (q) filters.push(`Search: "${q}" (${rows.length} of ${data.rows.length} rows)`);
  const sortCol = meta.columns.find((c) => c.key === sort.key);
  if (sortCol) filters.push(`Sorted by ${sortCol.label}, ${sort.dir === "desc" ? "highest first" : "lowest first"}`);

  return {
    title: meta.title,
    generatedAt: nowIst(),
    filters,
    summary: data.summary,
    columns: meta.columns,
    rows,
    totals: totalsOf(rows, meta.columns),
    notes: [...meta.notes, ...(data.truncated ? ["Only the first 5,000 rows are included. Narrow the filters to see the rest."] : [])],
  };
}

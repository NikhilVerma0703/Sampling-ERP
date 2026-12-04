"use client";

// Report table: sort by any column, search, page, totals of what is shown,
// and Excel / PDF export of exactly that view (filters + search + sort).
// The rows are aggregates (one per colour, customer…), so sorting and search
// run in the browser using the same functions as the exports.

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/basics";
import { applyTableQuery, formatCell, totalsOf, type ReportColumn, type ReportRow, type ReportSort } from "@/lib/domain/report-table";
import { cn } from "@/lib/utils";

const PAGE_SIZES = [25, 50, 100, 250];

export function ReportTable({ columns, rows, defaultSort, exportHref, title }: { columns: ReportColumn[]; rows: ReportRow[]; defaultSort: ReportSort; exportHref: string; title: string }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<ReportSort>(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const shown = useMemo(() => applyTableQuery(rows, columns, q, sort), [rows, columns, q, sort]);
  const totals = useMemo(() => totalsOf(shown, columns), [shown, columns]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages);
  const slice = shown.slice((current - 1) * pageSize, current * pageSize);

  const exportUrl = (format: "xlsx" | "pdf") => {
    const u = new URLSearchParams(exportHref.split("?")[1] ?? "");
    u.set("format", format);
    u.set("sort", sort.key);
    u.set("dir", sort.dir);
    if (q.trim()) u.set("q", q.trim());
    return `${exportHref.split("?")[0]}?${u}`;
  };
  const toggleSort = (c: ReportColumn) => {
    setPage(1);
    setSort((s) => (s.key === c.key ? { key: c.key, dir: s.dir === "desc" ? "asc" : "desc" } : { key: c.key, dir: c.kind === "text" ? "asc" : "desc" }));
  };
  const numeric = (c: ReportColumn) => c.kind !== "text" && c.kind !== "date";

  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            className="input pl-8 pr-8"
            placeholder={`Search ${columns.filter((c) => c.kind === "text").map((c) => c.label.toLowerCase()).slice(0, 3).join(", ")}…`}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            aria-label="Search this report"
          />
          {q && (
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700" onClick={() => setQ("")} aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <span className="text-sm text-gray-500">
          {q ? `${shown.length.toLocaleString("en-IN")} of ${rows.length.toLocaleString("en-IN")}` : rows.length.toLocaleString("en-IN")} row{shown.length === 1 ? "" : "s"}
        </span>
        <div className="ml-auto flex gap-2">
          <a href={exportUrl("xlsx")} className="btn-secondary btn-sm" title="Excel file of this view: filters, search and sort">
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a href={exportUrl("pdf")} target="_blank" rel="noopener" className="btn-secondary btn-sm" title="PDF of this view: filters, search and sort">
            <FileText className="h-3.5 w-3.5" /> PDF
          </a>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-100 text-sm">
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort.key === c.key;
                const Icon = !active ? ArrowUpDown : sort.dir === "desc" ? ArrowDown : ArrowUp;
                return (
                  <th key={c.key} className={cn("th whitespace-nowrap", numeric(c) && "text-right")} title={c.hint} aria-sort={active ? (sort.dir === "desc" ? "descending" : "ascending") : "none"}>
                    <button type="button" onClick={() => toggleSort(c)} className={cn("inline-flex items-center gap-1 uppercase hover:text-gray-800", active && "text-gray-800")}>
                      {c.label}
                      <Icon className="h-3 w-3 shrink-0" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {slice.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-10 text-center text-sm text-gray-500">
                  {rows.length === 0 ? "No records for these filters." : "Nothing matches this search."}
                </td>
              </tr>
            ) : (
              slice.map((r, i) => (
                <tr key={i} className="hover:bg-gray-50/70">
                  {columns.map((c) => (
                    <td key={c.key} className={cn("td whitespace-nowrap", numeric(c) && "num", c.key === "rank" && "text-gray-400")}>
                      <Cell row={r} col={c} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {totals && shown.length > 0 && (
            <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={cn("td whitespace-nowrap", numeric(c) && "num")}>
                    {i === 0 ? (q ? "Total (shown)" : "Total") : c.total ? formatCell(totals[c.key], c.kind) : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
        <span>
          {shown.length === 0 ? 0 : ((current - 1) * pageSize + 1).toLocaleString("en-IN")}–{Math.min(shown.length, current * pageSize).toLocaleString("en-IN")} of{" "}
          <span className="font-medium">{shown.length.toLocaleString("en-IN")}</span>
        </span>
        <div className="flex items-center gap-2">
          <select
            className="input w-auto py-1"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Rows per page"
          >
            {PAGE_SIZES.map((s) => (
              <option key={s} value={s}>
                {s} / page
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary btn-sm" disabled={current <= 1} onClick={() => setPage(current - 1)} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums">
            {current} / {pages}
          </span>
          <button type="button" className="btn-secondary btn-sm" disabled={current >= pages} onClick={() => setPage(current + 1)} aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}

function Cell({ row, col }: { row: ReportRow; col: ReportColumn }) {
  const v = row[col.key];
  const text = formatCell(v, col.kind);
  if (col.badges && typeof v === "string" && col.badges[v]) return <Badge tone={col.badges[v]}>{v}</Badge>;
  const href = col.hrefKey ? row[col.hrefKey] : null;
  if (href && text && text !== "—") {
    return (
      <Link href={String(href)} className={cn("hover:underline", col.kind === "text" ? "font-medium text-brand" : "text-brand")}>
        {text}
      </Link>
    );
  }
  if (col.kind === "text" && (col.key === "colour" || col.key === "series" || col.key === "customer" || col.key === "salesperson")) return <span className="font-medium text-gray-900">{text}</span>;
  if (col.key === "shortage" && Number(v) > 0) return <span className="font-semibold text-red-600">{text}</span>;
  if (col.key === "pending" && Number(v) > 0) return <span className="text-amber-700">{text}</span>;
  return <>{text}</>;
}

// The shape of an MIS report table: plain, serialisable column definitions and
// rows, plus the search / sort / totals rules. The screen table, the Excel
// export and the PDF export all use these same functions, so an export always
// matches what is on screen.

export type ReportCellValue = string | number | null;
export type ReportRow = Record<string, ReportCellValue>;

export type ReportColumnKind = "text" | "qty" | "int" | "pct" | "date";

export type ReportColumn = {
  key: string;
  label: string;
  kind: ReportColumnKind;
  /** Short explanation shown as the header tooltip and in the export notes. */
  hint?: string;
  /** Row key holding a link for this cell (screen only). */
  hrefKey?: string;
  /** Totals row: "sum" adds the column; a ratio recomputes part ÷ whole × 100 from summed columns. */
  total?: "sum" | { ratio: [string, string] };
  /** Relative column width for Excel (characters) and PDF (weight). */
  width?: number;
  /** Included in the search box. Text columns are searchable unless set false. */
  searchable?: boolean;
  /** Text values shown as a coloured badge (screen only), e.g. { "Short now": "red" }. */
  badges?: Record<string, "red" | "amber" | "green" | "gray">;
};

export type ReportSort = { key: string; dir: "asc" | "desc" };

const isNumeric = (c: ReportColumn) => c.kind !== "text" && c.kind !== "date";

/** Case-insensitive "contains" search across the searchable columns. */
export function searchRows(rows: ReportRow[], columns: ReportColumn[], q: string): ReportRow[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return rows;
  const keys = columns.filter((c) => c.searchable ?? c.kind === "text").map((c) => c.key);
  return rows.filter((r) => keys.some((k) => String(r[k] ?? "").toLowerCase().includes(needle)));
}

/** Stable sort; empty values always last, numbers numerically, text naturally ("1009" before "1010"). */
export function sortRows(rows: ReportRow[], columns: ReportColumn[], sort: ReportSort | null): ReportRow[] {
  if (!sort) return rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col) return rows;
  const sign = sort.dir === "desc" ? -1 : 1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = a.r[col.key];
      const y = b.r[col.key];
      const xe = x == null || x === "";
      const ye = y == null || y === "";
      if (xe || ye) return xe && ye ? a.i - b.i : xe ? 1 : -1;
      const c = isNumeric(col) ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return c * sign || a.i - b.i;
    })
    .map((x) => x.r);
}

export function applyTableQuery(rows: ReportRow[], columns: ReportColumn[], q: string, sort: ReportSort | null): ReportRow[] {
  return sortRows(searchRows(rows, columns, q), columns, sort);
}

/** Totals over the given rows: sums, and ratios recomputed from the sums (never an average of percentages). */
export function totalsOf(rows: ReportRow[], columns: ReportColumn[]): ReportRow | null {
  if (!columns.some((c) => c.total)) return null;
  const sum = (key: string) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const out: ReportRow = {};
  for (const c of columns) {
    if (c.total === "sum") out[c.key] = c.kind === "pct" ? Math.round(sum(c.key) * 10) / 10 : sum(c.key);
    else if (c.total && typeof c.total === "object") {
      const [part, whole] = c.total.ratio;
      const w = sum(whole);
      out[c.key] = w ? Math.round((sum(part) / w) * 1000) / 10 : null;
    }
  }
  return out;
}

/** Reads ?sort=key&dir=asc|desc against the known columns. */
export function parseSort(columns: ReportColumn[], key: string | null | undefined, dir: string | null | undefined, fallback: ReportSort): ReportSort {
  if (!key || !columns.some((c) => c.key === key)) return fallback;
  return { key, dir: dir === "asc" ? "asc" : "desc" };
}

/** Display text of a cell (screen tooltips, PDF). */
export function formatCell(v: ReportCellValue, kind: ReportColumnKind): string {
  if (v == null || v === "") return kind === "text" ? "" : "—";
  if (kind === "pct") return `${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
  if (kind === "qty" || kind === "int") return Number(v).toLocaleString("en-IN");
  if (kind === "date") {
    const [y, m, d] = String(v).split("-").map(Number);
    if (!y || !m || !d) return String(v);
    return `${String(d).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
  }
  return String(v);
}

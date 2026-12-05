"use client";

// Thin TanStack Table wrapper: rendering, expandable rows and column
// management (show/hide, remembered per table in the browser). Sorting,
// filtering and paging are done on the server through the URL (ListControls),
// so the table stays fast with thousands of records.

import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
  type VisibilityState,
} from "@tanstack/react-table";
import { Fragment, useEffect, useRef, useState } from "react";
import { Columns3 } from "lucide-react";
import { cn } from "@/lib/utils";

export type { ColumnDef };

type Meta<T> = {
  label?: string;
  className?: string;
  /** Merges this cell down over following rows: the number of rows it covers, or 0 when a cell above covers it. */
  rowSpan?: (row: T) => number;
  /** Fixed column width in px (needed for the offset of pinned columns after it). */
  width?: number;
  /** Pins the column while the table scrolls sideways (stickyHeader tables, md screens and up). */
  pin?: { side: "left" | "right"; offset: number; edge?: boolean };
};
const metaOf = <T,>(c: { columnDef: ColumnDef<T, unknown> }) => c.columnDef.meta as Meta<T> | undefined;

function pinProps<T>(meta: Meta<T> | undefined, sticky: boolean) {
  const style: React.CSSProperties = {};
  if (meta?.width) Object.assign(style, { width: meta.width, minWidth: meta.width, maxWidth: meta.width });
  const pin = sticky ? meta?.pin : undefined;
  // The offset goes in a variable that only the md+ rule reads, so phones scroll every column normally.
  if (pin) (style as Record<string, string | number>)[`--pin-${pin.side}`] = `${pin.offset}px`;
  return {
    style,
    className: pin
      ? cn("is-pinned", pin.side === "left" ? "is-pinned-l" : "is-pinned-r", pin.edge && (pin.side === "left" ? "is-pinned-edge-left" : "is-pinned-edge-right"))
      : undefined,
  };
}

export function DataTable<T>({
  columns,
  data,
  storageKey,
  renderSubRow,
  getRowId,
  empty,
  toolbar,
  footer,
  rowClassName,
  renderBeforeRow,
  grid = false,
  stickyHeader = false,
}: {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  storageKey: string;
  renderSubRow?: (row: Row<T>) => React.ReactNode;
  getRowId?: (row: T) => string;
  empty?: React.ReactNode;
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  rowClassName?: (row: T) => string | undefined;
  /** Extra full-width rows (e.g. group headings) placed before a row; `prev` is the row above it on this page. */
  renderBeforeRow?: (row: T, prev: T | undefined, colSpan: number) => React.ReactNode;
  /** Ruled grid: borders between every row and column (see .table-grid). */
  grid?: boolean;
  /** Header stays in view while the rows scroll, and columns with meta.pin stay put sideways (see .table-sticky). */
  stickyHeader?: boolean;
}) {
  const [visibility, setVisibility] = useState<VisibilityState>({});
  const [expanded, setExpanded] = useState({});
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`cols:${storageKey}`);
      if (saved) setVisibility(JSON.parse(saved));
    } catch {
      /* storage unavailable: use defaults */
    }
  }, [storageKey]);
  const changeVisibility = (v: VisibilityState) => {
    setVisibility(v);
    try {
      localStorage.setItem(`cols:${storageKey}`, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  };

  const table = useReactTable({
    data,
    columns,
    state: { columnVisibility: visibility, expanded },
    onColumnVisibilityChange: (u) => changeVisibility(typeof u === "function" ? u(visibility) : u),
    onExpandedChange: setExpanded,
    getRowCanExpand: () => !!renderSubRow,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowId,
  });

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">{toolbar}</div>
        <ColumnMenu table={table} />
      </div>
      {/* Grid: the last row's bottom lines (merged cells too) tuck under the footer's own line.
          Sticky: the rows scroll inside the card (up to the screen height) under a fixed header. */}
      <div className={cn(stickyHeader ? "max-h-[calc(100vh-10rem)] overflow-auto overscroll-x-contain" : "overflow-x-auto", grid && !stickyHeader && "overflow-y-hidden")}>
        <table className={cn("min-w-full", grid ? (stickyHeader ? "table-grid table-sticky" : "table-grid -mb-px") : "divide-y divide-gray-100")}>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const meta = metaOf(h.column);
                  const pin = pinProps(meta, stickyHeader);
                  return (
                    <th key={h.id} className={cn("th", meta?.className, pin.className)} style={pin.style}>
                      {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className={cn("bg-white", !grid && "divide-y divide-gray-100")}>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={table.getVisibleLeafColumns().length}>{empty ?? <div className="p-8 text-center text-sm text-gray-500">No records</div>}</td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row, i, all) => (
                <Fragment key={row.id}>
                  {renderBeforeRow?.(row.original, all[i - 1]?.original, row.getVisibleCells().length)}
                  <tr
                    data-expanded={row.getIsExpanded() || undefined}
                    className={cn(
                      "transition",
                      // Pinned cells take the row's colour, so it must be solid there.
                      stickyHeader ? "bg-white hover:bg-[#f6fafb] data-[expanded]:bg-[#eef5f7]" : grid ? "hover:bg-brand-50/40" : "hover:bg-gray-50/70",
                      !stickyHeader && row.getIsExpanded() && "bg-brand-50/30",
                      rowClassName?.(row.original),
                    )}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = metaOf(cell.column);
                      const span = meta?.rowSpan?.(row.original);
                      if (span === 0) return null;
                      const pin = pinProps(meta, stickyHeader);
                      return (
                        <td key={cell.id} rowSpan={span && span > 1 ? span : undefined} className={cn("td", meta?.className, pin.className)} style={pin.style}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                  {row.getIsExpanded() && renderSubRow && (
                    <tr>
                      <td colSpan={row.getVisibleCells().length} className="bg-gray-50/80 px-3 py-3">
                        {renderSubRow(row)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

function ColumnMenu<T>({ table }: { table: ReturnType<typeof useReactTable<T>> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  // A column is listed by meta.label, or by its header when that is plain text.
  const labelOf = (c: (typeof hideableAll)[number]) =>
    (c.columnDef.meta as { label?: string } | undefined)?.label ?? (typeof c.columnDef.header === "string" ? c.columnDef.header : null);
  const hideableAll = table.getAllLeafColumns();
  const hideable = hideableAll.filter((c) => c.getCanHide() && labelOf(c));
  if (hideable.length === 0) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn-secondary btn-sm" onClick={() => setOpen((o) => !o)}>
        <Columns3 className="h-3.5 w-3.5" /> Columns
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
          {hideable.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
              {labelOf(c)}
            </label>
          ))}
          <button type="button" className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-brand hover:bg-brand-50" onClick={() => table.resetColumnVisibility()}>
            Show all columns
          </button>
        </div>
      )}
    </div>
  );
}

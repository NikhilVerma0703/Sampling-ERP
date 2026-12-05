"use client";

import Link from "next/link";
import { History, ListTree } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { ClearFilters, FilterSelect, Pagination, SearchBox, SortHeader, useQueryUpdater } from "@/components/ui/ListControls";
import { formatDateTime } from "@/lib/domain/dates";
import { groupNumber } from "@/lib/domain/stock-groups";
import type { StockRow } from "@/lib/server/inventory";
import { cn } from "@/lib/utils";

type Opt = { value: string; label: string };
const n = (x: number) => x.toLocaleString("en-IN");
const plural = (x: number, word: string) => `${n(x)} ${word}${x === 1 ? "" : "s"}`;
const sameSize = (a: StockRow | undefined, b: StockRow) => !!a && a.colourId === b.colourId && a.size === b.size;

/**
 * Stock balance. By default in catalogue order: a numbered heading for each
 * series (1) and colour (1.1), then each size (1.1.1) with all its thickness /
 * finish combinations. Sorting by a column shows a flat list instead.
 */
export function StockTable({
  rows,
  total,
  page,
  pageSize,
  grouped,
  series,
  sizes,
  thicknesses,
  finishes,
}: {
  rows: StockRow[];
  total: number;
  page: number;
  pageSize: number;
  grouped: boolean;
  series: Opt[];
  sizes: Opt[];
  thicknesses: Opt[];
  finishes: Opt[];
}) {
  const { update } = useQueryUpdater();

  const common: ColumnDef<StockRow, unknown>[] = [
    { accessorKey: "thickness", header: "Thickness" },
    { accessorKey: "finish", header: "Finish" },
    {
      accessorKey: "quantity",
      header: () => <SortHeader label="Balance" sortKey="quantity" defaultDir="desc" />,
      meta: { label: "Balance", className: "num" },
      cell: ({ row }) => {
        const r = row.original;
        return <span className={cn("font-semibold", r.quantity === 0 ? "text-red-600" : "text-gray-900")}>{n(r.quantity)}</span>;
      },
    },
    {
      accessorKey: "openDemand",
      header: "Open demand",
      meta: { className: "num" },
      cell: ({ row }) => (row.original.openDemand ? n(row.original.openDemand) : <span className="text-gray-300">0</span>),
    },
    {
      accessorKey: "free",
      header: "Free after demand",
      meta: { className: "num" },
      cell: ({ row }) => {
        const f = row.original.free;
        return <span className={cn(f < 0 ? "font-semibold text-red-600" : "text-gray-700")}>{f < 0 ? `Short ${n(-f)}` : n(f)}</span>;
      },
    },
    { accessorKey: "updatedAt", header: () => <SortHeader label="Last movement" sortKey="updatedAt" defaultDir="desc" />, meta: { label: "Last movement" }, cell: ({ row }) => <span className="text-xs text-gray-500">{formatDateTime(row.original.updatedAt)}</span> },
    {
      id: "history",
      header: "",
      enableHiding: false,
      cell: ({ row }) => (
        <Link href={`/inventory/transactions?stockItemId=${row.original.id}`} className="btn-ghost btn-sm" title="Transaction history">
          <History className="h-3.5 w-3.5" />
        </Link>
      ),
    },
  ];

  const flat: ColumnDef<StockRow, unknown>[] = [
    { accessorKey: "seriesName", header: "Series" },
    { accessorKey: "code", header: () => <SortHeader label="Code" sortKey="code" />, meta: { label: "Code" }, cell: ({ row }) => <span className="font-mono text-xs">{row.original.code ?? "—"}</span> },
    {
      accessorKey: "colourName",
      header: () => <SortHeader label="Colour Name" sortKey="colour" />,
      meta: { label: "Colour Name" },
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.colourName}
          {row.original.colourStatus === "DISCONTINUED" && <Badge tone="amber" className="ml-1.5">Disc.</Badge>}
        </span>
      ),
    },
    { accessorKey: "size", header: () => <SortHeader label="Size" sortKey="size" />, meta: { label: "Size" } },
    ...common,
  ];

  // Series and colour are the headings; the size (with its number) shows once per block.
  const tree: ColumnDef<StockRow, unknown>[] = [
    {
      id: "groupSize",
      accessorKey: "size",
      header: "Size",
      enableHiding: false,
      meta: { className: "pl-12" },
      cell: ({ row, table }) => {
        const r = row.original;
        if (!r.group || sameSize(table.getRowModel().rows[row.index - 1]?.original, r)) return null;
        return (
          <span className="whitespace-nowrap">
            <span className="mr-2 text-xs tabular-nums text-gray-400">{groupNumber(r.group, "size")}</span>
            <span className="font-medium text-gray-900">{r.size}</span>
          </span>
        );
      },
    },
    ...common,
  ];

  // Rows that continue a size block on this page get a lighter line above them.
  const continuing = useMemo(() => new Set(rows.flatMap((r, i) => (grouped && sameSize(rows[i - 1], r) ? [r.id] : []))), [rows, grouped]);

  const headings = (r: StockRow, prev: StockRow | undefined, colSpan: number) => {
    const g = r.group;
    if (!g) return null;
    const newSeries = !prev || prev.seriesName !== r.seriesName;
    const newColour = newSeries || prev.colourId !== r.colourId;
    return (
      <>
        {newSeries && (
          <tr className="bg-brand-50">
            <td colSpan={colSpan} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-brand px-1.5 text-xs font-semibold tabular-nums text-white">{g.seriesNo}</span>
                <span className="text-sm font-semibold uppercase tracking-wide text-brand-800">{r.seriesName}</span>
                {!g.seriesStart && <span className="text-xs text-gray-500">(continued)</span>}
                <span className="ml-auto text-xs text-gray-600">
                  {plural(g.series.colours, "colour")} · {plural(g.series.combinations, "combination")} · <b className="text-gray-900">{n(g.series.pieces)}</b> pcs
                </span>
              </div>
            </td>
          </tr>
        )}
        {newColour && (
          <tr className="bg-gray-50/80">
            <td colSpan={colSpan} className="py-2 pl-7 pr-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs font-semibold tabular-nums text-gray-500">{groupNumber(g, "colour")}</span>
                <span className="font-semibold text-gray-900">{r.colourName}</span>
                {r.code && <span className="font-mono text-xs text-gray-500">{r.code}</span>}
                {r.colourStatus === "DISCONTINUED" && <Badge tone="amber">Discontinued</Badge>}
                {!g.colourStart && <span className="text-xs text-gray-500">(continued)</span>}
                <span className="ml-auto text-xs text-gray-600">
                  {plural(g.colour.combinations, "combination")} · <b className="text-gray-900">{n(g.colour.pieces)}</b> pcs
                </span>
              </div>
            </td>
          </tr>
        )}
      </>
    );
  };

  return (
    <DataTable
      storageKey="stock"
      columns={grouped ? tree : flat}
      data={rows}
      getRowId={(r) => r.id}
      renderBeforeRow={grouped ? headings : undefined}
      rowClassName={(r) => (continuing.has(r.id) ? "!border-t-gray-50" : undefined)}
      toolbar={
        <>
          <SearchBox placeholder="Search colour, code, series…" />
          <FilterSelect paramKey="seriesId" placeholder="All series" options={series} />
          <FilterSelect paramKey="sizeId" placeholder="Any size" options={sizes} />
          <FilterSelect paramKey="thicknessId" placeholder="Any thickness" options={thicknesses} />
          <FilterSelect paramKey="finishId" placeholder="Any finish" options={finishes} />
          <FilterSelect
            paramKey="stock"
            placeholder="Any stock"
            options={[
              { value: "in", label: "In stock" },
              { value: "out", label: "Out of stock" },
              { value: "short", label: "Short vs open requests" },
            ]}
          />
          {!grouped && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => update({ sort: null, dir: null })} title="Series → Colour → Size, numbered">
              <ListTree className="h-3.5 w-3.5" /> Group by series &amp; colour
            </button>
          )}
          <ClearFilters keys={["q", "seriesId", "sizeId", "thicknessId", "finishId", "stock", "sort", "dir"]} />
        </>
      }
      footer={<Pagination page={page} pageSize={pageSize} total={total} />}
      empty={<div className="p-10 text-center text-sm text-gray-500">No stock matches. Add stock from “Add / Adjust Stock”.</div>}
    />
  );
}

"use client";

import Link from "next/link";
import { History } from "lucide-react";
import { Badge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { ClearFilters, FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/ui/ListControls";
import { formatDateTime } from "@/lib/domain/dates";
import type { StockRow } from "@/lib/server/inventory";
import { cn } from "@/lib/utils";

type Opt = { value: string; label: string };

export function StockTable({
  rows,
  total,
  page,
  pageSize,
  series,
  sizes,
  thicknesses,
  finishes,
}: {
  rows: StockRow[];
  total: number;
  page: number;
  pageSize: number;
  series: Opt[];
  sizes: Opt[];
  thicknesses: Opt[];
  finishes: Opt[];
}) {
  const columns: ColumnDef<StockRow, unknown>[] = [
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
    { accessorKey: "thickness", header: "Thickness" },
    { accessorKey: "finish", header: "Finish" },
    {
      accessorKey: "quantity",
      header: () => <SortHeader label="Balance" sortKey="quantity" defaultDir="desc" />,
      meta: { label: "Balance", className: "num" },
      cell: ({ row }) => {
        const r = row.original;
        return <span className={cn("font-semibold", r.quantity === 0 ? "text-red-600" : "text-gray-900")}>{r.quantity.toLocaleString("en-IN")}</span>;
      },
    },
    {
      accessorKey: "openDemand",
      header: "Open demand",
      meta: { className: "num" },
      cell: ({ row }) => (row.original.openDemand ? row.original.openDemand.toLocaleString("en-IN") : <span className="text-gray-300">0</span>),
    },
    {
      accessorKey: "free",
      header: "Free after demand",
      meta: { className: "num" },
      cell: ({ row }) => {
        const f = row.original.free;
        return <span className={cn(f < 0 ? "font-semibold text-red-600" : "text-gray-700")}>{f < 0 ? `Short ${(-f).toLocaleString("en-IN")}` : f.toLocaleString("en-IN")}</span>;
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

  return (
    <>
      <DataTable
        storageKey="stock"
        columns={columns}
        data={rows}
        getRowId={(r) => r.id}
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
            <ClearFilters keys={["q", "seriesId", "sizeId", "thicknessId", "finishId", "stock", "sort", "dir"]} />
          </>
        }
        footer={<Pagination page={page} pageSize={pageSize} total={total} />}
        empty={<div className="p-10 text-center text-sm text-gray-500">No stock matches. Add stock from “Add / Adjust Stock”.</div>}
      />
    </>
  );
}

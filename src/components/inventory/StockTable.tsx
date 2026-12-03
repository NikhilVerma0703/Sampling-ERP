"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { History, Pencil } from "lucide-react";
import { setReorderLevelAction } from "@/app/actions/inventory";
import { Badge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { ClearFilters, FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/ui/ListControls";
import { Modal } from "@/components/ui/Modal";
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
  const [reorder, setReorder] = useState<StockRow | null>(null);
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
        const low = r.reorderLevel != null && r.quantity <= r.reorderLevel;
        return <span className={cn("font-semibold", r.quantity === 0 ? "text-red-600" : low ? "text-amber-600" : "text-gray-900")}>{r.quantity.toLocaleString("en-IN")}</span>;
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
    {
      accessorKey: "reorderLevel",
      header: "Reorder level",
      meta: { className: "num" },
      cell: ({ row }) => (
        <button type="button" className="inline-flex items-center gap-1 text-gray-600 hover:text-brand" onClick={() => setReorder(row.original)}>
          {row.original.reorderLevel ?? "—"} <Pencil className="h-3 w-3" />
        </button>
      ),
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
                { value: "low", label: "At / below reorder level" },
                { value: "short", label: "Short vs open requests" },
              ]}
            />
            <ClearFilters keys={["q", "seriesId", "sizeId", "thicknessId", "finishId", "stock", "sort", "dir"]} />
          </>
        }
        footer={<Pagination page={page} pageSize={pageSize} total={total} />}
        empty={<div className="p-10 text-center text-sm text-gray-500">No stock matches. Add stock from “Add / Adjust Stock”.</div>}
      />
      {reorder && <ReorderDialog row={reorder} onClose={() => setReorder(null)} />}
    </>
  );
}

function ReorderDialog({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const [value, setValue] = useState(row.reorderLevel?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const level = value.trim() === "" ? null : Number(value);
    if (level != null && (!Number.isInteger(level) || level < 0)) return toast.error("Enter a whole number, or leave empty");
    setBusy(true);
    const res = await setReorderLevelAction(row.id, level);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Reorder level"
      description={`${row.colourName} · ${row.size} · ${row.thickness} · ${row.finish}`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            Save
          </button>
        </>
      }
    >
      <label className="label">Warn when the balance is at or below</label>
      <input className="input" type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Leave empty for no warning" />
    </Modal>
  );
}

"use client";

import Link from "next/link";
import { ClipboardList, History, ListTree } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Badge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { FilterForm, FilterSelect, Pagination, SearchBox, SortHeader, UNAPPLIED, useFilterDraft, useQueryUpdater } from "@/components/ui/ListControls";
import { formatDateTime } from "@/lib/domain/dates";
import { groupNumber } from "@/lib/domain/stock-groups";
import type { StockRow } from "@/lib/server/inventory";
import { cn } from "@/lib/utils";

type Opt = { value: string; label: string };
type ColourOpt = Opt & { seriesId: string; seriesName: string };
const n = (x: number) => x.toLocaleString("en-IN");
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
  colours,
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
  colours: ColourOpt[];
  sizes: Opt[];
  thicknesses: Opt[];
  finishes: Opt[];
}) {
  const { update } = useQueryUpdater();

  const common: ColumnDef<StockRow, unknown>[] = [
    { accessorKey: "thickness", header: "Thickness", meta: { className: "w-28" } },
    { accessorKey: "finish", header: "Finish", meta: { className: "w-32" } },
    {
      accessorKey: "quantity",
      header: () => <SortHeader label="Balance" sortKey="quantity" defaultDir="desc" />,
      meta: { label: "Balance", className: "num w-28 bg-gray-50/60" },
      cell: ({ row }) => {
        const r = row.original;
        return <span className={cn("font-semibold", r.quantity === 0 ? "text-red-600" : "text-gray-900")}>{n(r.quantity)}</span>;
      },
    },
    {
      accessorKey: "openDemand",
      header: "Open demand",
      meta: { className: "num w-32" },
      cell: ({ row }) => (row.original.openDemand ? n(row.original.openDemand) : <span className="text-gray-300">0</span>),
    },
    {
      accessorKey: "free",
      header: "Free after demand",
      meta: { className: "num w-40" },
      cell: ({ row }) => {
        const f = row.original.free;
        return f < 0 ? (
          <span className="inline-flex rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-200">Short {n(-f)}</span>
        ) : (
          <span className="text-gray-700">{n(f)}</span>
        );
      },
    },
    {
      // Lifetime demand: every request for this exact combination, whatever its Live Status.
      accessorKey: "totalRequested",
      header: "Total requested qty",
      meta: { className: "num w-44" },
      cell: ({ row }) => {
        const r = row.original;
        if (!r.totalRequested) return <span className="text-gray-300">0</span>;
        return (
          <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
            <span className="font-medium text-gray-900" title={`${n(r.requestCount)} request${r.requestCount === 1 ? "" : "s"}`}>
              {n(r.totalRequested)} <span className="text-xs font-normal text-gray-500">pcs</span>
            </span>
            <Link
              href={`/inventory/requested/${r.id}`}
              className="btn-ghost btn-sm !px-1.5 text-brand"
              title="Complete Details: every request for this combination"
              aria-label={`Complete Details of requests for ${r.colourName} ${r.size} ${r.thickness} ${r.finish}`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
            </Link>
          </span>
        );
      },
    },
    { accessorKey: "updatedAt", header: () => <SortHeader label="Last movement" sortKey="updatedAt" defaultDir="desc" />, meta: { label: "Last movement", className: "w-48" }, cell: ({ row }) => <span className="whitespace-nowrap text-xs text-gray-500">{formatDateTime(row.original.updatedAt)}</span> },
    {
      id: "history",
      header: "",
      enableHiding: false,
      meta: { className: "w-12 text-center" },
      cell: ({ row }) => (
        <Link href={`/inventory/transactions?stockItemId=${row.original.id}`} className="btn-ghost btn-sm" title="Transaction history">
          <History className="h-3.5 w-3.5" />
        </Link>
      ),
    },
  ];

  const flat: ColumnDef<StockRow, unknown>[] = [
    { accessorKey: "seriesName", header: "Series", meta: { className: "w-32" } },
    { accessorKey: "code", header: () => <SortHeader label="Code" sortKey="code" />, meta: { label: "Code", className: "w-24" }, cell: ({ row }) => <span className="font-mono text-xs">{row.original.code ?? "—"}</span> },
    {
      accessorKey: "colourName",
      header: () => <SortHeader label="Colour Name" sortKey="colour" />,
      meta: { label: "Colour Name", className: "min-w-[12rem]" },
      cell: ({ row }) => (
        <span className="font-medium">
          {row.original.colourName}
          {row.original.colourStatus === "DISCONTINUED" && <Badge tone="amber" className="ml-1.5">Disc.</Badge>}
        </span>
      ),
    },
    { accessorKey: "size", header: () => <SortHeader label="Size" sortKey="size" />, meta: { label: "Size", className: "w-28" } },
    ...common,
  ];

  // Rows of one size block on this page: the first row's size cell spans them all.
  // (0 = covered by the cell above).
  const sizeSpan = useMemo(() => {
    const span = new Map<string, number>();
    let first = "";
    rows.forEach((r, i) => {
      if (i > 0 && sameSize(rows[i - 1], r)) {
        span.set(r.id, 0);
        span.set(first, span.get(first)! + 1);
      } else {
        first = r.id;
        span.set(r.id, 1);
      }
    });
    return span;
  }, [rows]);

  // Series and colour are the headings; each size (with its number) is one merged cell.
  const tree: ColumnDef<StockRow, unknown>[] = [
    {
      id: "groupSize",
      accessorKey: "size",
      header: "Size",
      enableHiding: false,
      meta: { className: "w-40 bg-gray-50/60 !pl-10", rowSpan: (r: StockRow) => sizeSpan.get(r.id) ?? 1 },
      cell: ({ row }) => {
        const r = row.original;
        if (!r.group) return null;
        return (
          <span className="flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-xs tabular-nums text-gray-400">{groupNumber(r.group, "size")}</span>
            <span className="font-semibold text-gray-900">{r.size}</span>
          </span>
        );
      },
    },
    ...common,
  ];

  const headings = (r: StockRow, prev: StockRow | undefined, colSpan: number) => {
    const g = r.group;
    if (!g) return null;
    const newSeries = !prev || prev.seriesName !== r.seriesName;
    const newColour = newSeries || prev.colourId !== r.colourId;
    return (
      <>
        {newSeries && (
          <tr>
            <td colSpan={colSpan} className="border-l-4 !border-b-brand-200 !border-l-brand bg-brand-50 !py-2.5 px-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-brand px-1.5 text-xs font-semibold tabular-nums text-white">{g.seriesNo}</span>
                <span className="text-sm font-bold uppercase tracking-wider text-brand-800">{r.seriesName}</span>
                <span className="text-[11px] font-medium uppercase tracking-wide text-brand-700/70">Series</span>
                {!g.seriesStart && <span className="text-xs text-gray-500">(continued)</span>}
                <Totals className="divide-brand-200" items={[[g.series.colours, "colour"], [g.series.combinations, "combination"], [g.series.pieces, "pc"]]} />
              </div>
            </td>
          </tr>
        )}
        {newColour && (
          <tr>
            <td colSpan={colSpan} className="border-l-4 !border-l-brand-200 bg-gray-50 !py-2 pl-6 pr-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-[2rem] text-xs font-semibold tabular-nums text-gray-500">{groupNumber(g, "colour")}</span>
                <span className="font-semibold text-gray-900">{r.colourName}</span>
                {r.code && <span className="rounded border border-gray-300 bg-white px-1.5 py-px font-mono text-[11px] text-gray-600">{r.code}</span>}
                {r.colourStatus === "DISCONTINUED" && <Badge tone="amber">Discontinued</Badge>}
                {!g.colourStart && <span className="text-xs text-gray-500">(continued)</span>}
                <Totals className="divide-gray-300" items={[[g.colour.combinations, "combination"], [g.colour.pieces, "pc"]]} />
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
      grid
      renderBeforeRow={grouped ? headings : undefined}
      toolbar={
        <>
          <FilterForm keys={["q", "seriesId", "colourId", "sizeId", "thicknessId", "finishId", "stock"]} clearAlso={["sort", "dir"]}>
          <SearchBox placeholder="Search colour, code, series…" />
          <FilterSelect paramKey="seriesId" placeholder="All series" options={series} />
          <ColourFilter colours={colours} />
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
          </FilterForm>
          {!grouped && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => update({ sort: null, dir: null })} title="Series → Colour → Size, numbered">
              <ListTree className="h-3.5 w-3.5" /> Group by series &amp; colour
            </button>
          )}
        </>
      }
      footer={<Pagination page={page} pageSize={pageSize} total={total} />}
      empty={<div className="p-10 text-center text-sm text-gray-500">No stock matches. Add stock from “Add / Adjust Stock”.</div>}
    />
  );
}

/**
 * All colours, grouped by series; with a series picked, only that series' colours.
 * Picking another series clears a colour that isn't in it.
 */
function ColourFilter({ colours }: { colours: ColourOpt[] }) {
  const f = useFilterDraft();
  const seriesId = f.value("seriesId");
  const colourId = f.value("colourId");
  const list = useMemo(() => (seriesId ? colours.filter((c) => c.seriesId === seriesId) : colours), [colours, seriesId]);
  useEffect(() => {
    if (colourId && !list.some((c) => c.value === colourId)) f.set("colourId", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId]);
  const groups = useMemo(() => {
    const m = new Map<string, ColourOpt[]>();
    for (const c of list) m.set(c.seriesName, [...(m.get(c.seriesName) ?? []), c]);
    return [...m];
  }, [list]);
  const option = (c: ColourOpt) => (
    <option key={c.value} value={c.value}>
      {c.label}
    </option>
  );
  return (
    <select
      aria-label="Colour"
      className={cn("input w-auto min-w-[9rem] max-w-[16rem]", f.changed("colourId") && UNAPPLIED)}
      value={colourId}
      onChange={(e) => f.set("colourId", e.target.value)}
    >
      <option value="">All colours</option>
      {seriesId
        ? list.map(option)
        : groups.map(([name, cs]) => (
            <optgroup key={name} label={name}>
              {cs.map(option)}
            </optgroup>
          ))}
    </select>
  );
}

/** Heading totals as divided figures: "6 colours | 70 combinations | 1,007 pcs". */
function Totals({ items, className }: { items: [number, string][]; className?: string }) {
  return (
    <span className={cn("ml-auto flex items-center divide-x text-xs text-gray-600", className)}>
      {items.map(([value, word]) => (
        <span key={word} className="px-3 last:pr-0">
          <b className="font-semibold tabular-nums text-gray-900">{n(value)}</b> {word}
          {value === 1 ? "" : "s"}
        </span>
      ))}
    </span>
  );
}

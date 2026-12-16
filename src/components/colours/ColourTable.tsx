"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { updateColourAction } from "@/app/actions/colours";
import { Badge, Field } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { Modal } from "@/components/ui/Modal";
import { colourEditSchema } from "@/lib/validation/schemas";
import { FilterButtons, UNAPPLIED } from "@/components/ui/ListControls";
import { cn } from "@/lib/utils";
import { AddColourDialog } from "./AddColourDialog";
import { DeleteColourDialog } from "./DeleteColourDialog";
import { filterColours } from "./colour-search";
import type { z } from "zod";

const NO_FILTERS = { q: "", series: "", status: "" };

export type ColourRow = {
  id: string;
  /** S.NO.: fixed per colour, so it stays the same when the list is filtered. */
  serialNo: number;
  seriesId: string;
  seriesName: string;
  code: string | null;
  name: string;
  status: "ACTIVE" | "DISCONTINUED";
  source: string;
  notes: string | null;
  stockLines: number;
  stockQty: number;
  requestLines: number;
};

export function ColourTable({ rows, series }: { rows: ColourRow[]; series: { id: string; name: string }[] }) {
  const router = useRouter();
  // Filters are collected in `draft` and take effect on Apply Filters (or Enter).
  const [draft, setDraft] = useState(NO_FILTERS);
  const [applied, setApplied] = useState(NO_FILTERS);
  const { q, series: seriesFilter, status } = applied;
  const changed = (k: keyof typeof NO_FILTERS) => draft[k].trim() !== applied[k];
  const filtersDirty = (Object.keys(NO_FILTERS) as (keyof typeof NO_FILTERS)[]).some(changed);
  const filtersActive = Object.values(applied).filter(Boolean).length;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ColourRow | null>(null);
  const [deleting, setDeleting] = useState<ColourRow | null>(null);

  const data = useMemo(() => {
    let list = rows;
    if (seriesFilter) list = list.filter((r) => r.seriesName === seriesFilter);
    if (status) list = list.filter((r) => r.status === status);
    return filterColours(list, q);
  }, [rows, q, seriesFilter, status]);

  const columns: ColumnDef<ColourRow, unknown>[] = [
    {
      accessorKey: "serialNo",
      header: "S.NO.",
      enableHiding: false,
      meta: { className: "w-16 px-2 text-center" },
      cell: ({ row }) => <span className="text-xs font-semibold tabular-nums text-gray-500">{row.original.serialNo}</span>,
    },
    { accessorKey: "seriesName", header: "Series" },
    { accessorKey: "code", header: "Colour Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.code ?? "—"}</span> },
    { accessorKey: "name", header: "Colour Name", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (row.original.status === "ACTIVE" ? <Badge tone="green">Active</Badge> : <Badge tone="amber">Discontinued</Badge>),
    },
    { accessorKey: "stockQty", header: "Stock (pcs)", meta: { className: "num" }, cell: ({ row }) => row.original.stockQty.toLocaleString("en-IN") },
    { accessorKey: "stockLines", header: "Stock specs", meta: { className: "num" } },
    { accessorKey: "requestLines", header: "Request lines", meta: { className: "num" } },
    { accessorKey: "source", header: "Added by", cell: ({ row }) => <span className="text-xs text-gray-500">{row.original.source.replace("_", " ").toLowerCase()}</span> },
    {
      id: "actions",
      header: "Action",
      enableHiding: false,
      meta: { className: "w-24 text-center" },
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1">
          <button
            type="button"
            className="rounded p-1.5 text-gray-500 hover:bg-brand-50 hover:text-brand"
            title={`Edit ${row.original.name}`}
            aria-label={`Edit ${row.original.name}`}
            onClick={() => setEditing(row.original)}
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="rounded p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600"
            title={`Delete ${row.original.name}`}
            aria-label={`Delete ${row.original.name}`}
            onClick={() => setDeleting(row.original)}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </span>
      ),
    },
  ];

  return (
    <>
      <DataTable
        storageKey="colours"
        columns={columns}
        data={data}
        getRowId={(r) => r.id}
        toolbar={
          <>
            <form
              className="contents"
              aria-label="Filters"
              onSubmit={(e) => {
                e.preventDefault();
                setApplied({ q: draft.q.trim(), series: draft.series, status: draft.status });
              }}
            >
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input className={cn("input pl-8", changed("q") && UNAPPLIED)} placeholder="Search name, code, series…" value={draft.q} onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value }))} />
              </div>
              <select className={cn("input w-auto", changed("series") && UNAPPLIED)} value={draft.series} onChange={(e) => setDraft((d) => ({ ...d, series: e.target.value }))}>
                <option value="">All series</option>
                {series.map((s) => (
                  <option key={s.id}>{s.name}</option>
                ))}
              </select>
              <select className={cn("input w-auto", changed("status") && UNAPPLIED)} value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}>
                <option value="">Any status</option>
                <option value="ACTIVE">Active</option>
                <option value="DISCONTINUED">Discontinued</option>
              </select>
              <FilterButtons
                dirty={filtersDirty}
                active={filtersActive}
                canClear={filtersActive > 0 || filtersDirty}
                onClear={() => {
                  setDraft(NO_FILTERS);
                  setApplied(NO_FILTERS);
                }}
              />
            </form>
            <span className="text-xs text-gray-500">{data.length} of {rows.length}</span>
            <button type="button" className="btn-primary btn-sm ml-auto" onClick={() => setAdding(true)}>
              <Plus className="h-3.5 w-3.5" /> Add New Colour
            </button>
          </>
        }
      />
      <AddColourDialog open={adding} onClose={() => setAdding(false)} series={series} onAdded={() => router.refresh()} />
      {editing && <EditColour colour={editing} series={series} onClose={() => setEditing(null)} onSaved={() => router.refresh()} />}
      {deleting && <DeleteColourDialog colour={deleting} onClose={() => setDeleting(null)} onDeleted={() => router.refresh()} />}
    </>
  );
}

function EditColour({
  colour,
  series,
  onClose,
  onSaved,
}: {
  colour: ColourRow;
  series: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  // Series: pick another existing one (colour filed under the wrong series), or type a name (e.g. the correct spelling).
  const [newSeries, setNewSeries] = useState(false);
  const form = useForm<z.input<typeof colourEditSchema>>({
    resolver: zodResolver(colourEditSchema),
    defaultValues: { seriesId: colour.seriesId, seriesName: "", name: colour.name, code: colour.code ?? "", status: colour.status, notes: colour.notes ?? "" },
  });
  const submit = form.handleSubmit(async (v) => {
    if (newSeries && !v.seriesName) return form.setError("seriesName", { message: "Type the series name" });
    const res = await updateColourAction(colour.id, { ...v, seriesId: newSeries ? null : v.seriesId, seriesName: newSeries ? v.seriesName : null });
    if (!res.ok) {
      toast.error(res.error);
      for (const [k, m] of Object.entries(res.fieldErrors ?? {})) form.setError(k as "name", { message: m });
      return;
    }
    toast.success(res.message);
    onSaved();
    onClose();
  });
  const e = form.formState.errors;
  const pickedId = form.watch("seriesId");
  const moving = !newSeries && pickedId && pickedId !== colour.seriesId;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Edit ${colour.name}`}
      description="Stock and requests stay linked to this colour, so every change shows wherever it is used."
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Series Name" required error={e.seriesId?.message ?? e.seriesName?.message}>
          {newSeries ? (
            <input className="input" placeholder="Series name, e.g. Luminara" {...form.register("seriesName")} autoFocus />
          ) : (
            <select className="input" {...form.register("seriesId")}>
              {series.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="mt-1 text-xs text-brand hover:underline"
            onClick={() => {
              setNewSeries((v) => !v);
              form.clearErrors(["seriesId", "seriesName"]);
            }}
          >
            {newSeries ? "Choose an existing series" : "+ Type a series name (new series or corrected spelling)"}
          </button>
          {(moving || newSeries) && (
            <p className="mt-1 text-xs text-amber-700">
              Moves this colour from {colour.seriesName}. If no colour is left in {colour.seriesName}, that series is removed.
            </p>
          )}
        </Field>
        <Field label="Colour Name" required error={e.name?.message}>
          <input className="input" {...form.register("name")} />
        </Field>
        <Field label="Colour Code" hint="Optional" error={e.code?.message}>
          <input className="input" {...form.register("code")} />
        </Field>
        <Field label="Status">
          <select className="input" {...form.register("status")}>
            <option value="ACTIVE">Active</option>
            <option value="DISCONTINUED">Discontinued</option>
          </select>
        </Field>
        <Field label="Notes" error={e.notes?.message}>
          <textarea className="input" rows={2} {...form.register("notes")} />
        </Field>
      </form>
    </Modal>
  );
}

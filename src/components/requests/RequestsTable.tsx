"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FileSpreadsheet, MessageSquareText, Pencil, Truck } from "lucide-react";
import { patchRequestAction } from "@/app/actions/requests";
import { AvailabilityBadge, Badge, StatusBadge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { ClearFilters, DateFilter, FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/ui/ListControls";
import { Modal } from "@/components/ui/Modal";
import { REQUEST_STATUSES, REQUEST_STATUS_LABEL, TRANSPORT_MODES, TRANSPORT_MODE_LABEL, type RequestStatusName } from "@/lib/domain/constants";
import { formatDateTime, formatDay } from "@/lib/domain/dates";
import type { RequestListRow } from "@/lib/server/requests";
import { ItemsAvailabilityTable } from "./ItemsAvailabilityTable";
import { TransportFields, transportSummary, type TransportValue } from "./TransportFields";

type Editing =
  | { kind: "status"; row: RequestListRow; value: RequestStatusName; other: string }
  | { kind: "transport"; row: RequestListRow; value: TransportValue }
  | { kind: "remarks"; row: RequestListRow; value: string };

export function RequestsTable({ rows, total, page, pageSize, salespersons }: { rows: RequestListRow[]; total: number; page: number; pageSize: number; salespersons: string[] }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);

  const patch = async (id: string, data: Record<string, unknown>) => {
    setSaving(true);
    const res = await patchRequestAction(id, data);
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    toast.success(res.message);
    return true;
  };

  const columns: ColumnDef<RequestListRow, unknown>[] = [
    {
      id: "expand",
      header: "",
      enableHiding: false,
      cell: ({ row }) => (
        <button type="button" onClick={row.getToggleExpandedHandler()} className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Show colour lines">
          {row.getIsExpanded() ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
      ),
    },
    {
      accessorKey: "requestNo",
      header: () => <SortHeader label="Request ID" sortKey="requestNo" defaultDir="desc" />,
      meta: { label: "Request ID" },
      enableHiding: false,
      cell: ({ row }) => (
        <Link href={`/requests/${row.original.id}`} className="whitespace-nowrap font-semibold text-brand hover:underline">
          {row.original.requestNo}
        </Link>
      ),
    },
    { accessorKey: "requestDate", header: () => <SortHeader label="Request Date" sortKey="requestDate" defaultDir="desc" />, meta: { label: "Request Date" }, cell: ({ row }) => <span className="whitespace-nowrap">{formatDay(row.original.requestDate)}</span> },
    { accessorKey: "customerName", header: () => <SortHeader label="Customer" sortKey="customerName" />, meta: { label: "Customer" }, cell: ({ row }) => <span className="font-medium">{row.original.customerName}</span> },
    { accessorKey: "salesperson", header: () => <SortHeader label="Salesperson" sortKey="salesperson" />, meta: { label: "Salesperson" } },
    {
      id: "colours",
      header: "Colours",
      cell: ({ row }) => {
        const items = row.original.items;
        const names = Array.from(new Set(items.map((i) => i.colourName)));
        return (
          <div className="max-w-[16rem]">
            <div className="text-xs font-medium text-gray-700">
              {names.length} colour(s) · {items.length} line(s)
            </div>
            <div className="truncate text-xs text-gray-500" title={names.join(", ")}>
              {names.slice(0, 4).join(", ")}
              {names.length > 4 ? "…" : ""}
            </div>
          </div>
        );
      },
    },
    {
      id: "qty",
      header: "Qty (req / issued)",
      meta: { className: "num" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          {row.original.summary.requested.toLocaleString("en-IN")} <span className="text-gray-400">/ {row.original.summary.issued.toLocaleString("en-IN")}</span>
        </span>
      ),
    },
    {
      id: "availability",
      header: "Availability",
      cell: ({ row }) => {
        const s = row.original.summary;
        return (
          <div className="space-y-0.5">
            <AvailabilityBadge state={s.state} />
            {s.shortage > 0 && <div className="text-xs text-red-600">Short {s.shortage.toLocaleString("en-IN")} pcs</div>}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: () => <SortHeader label="Live Status" sortKey="status" />,
      meta: { label: "Live Status" },
      cell: ({ row }) => {
        const r = row.original;
        const notIssued = r.status === "DISPATCHED" && r.summary.outstanding > 0;
        return (
          <div className="space-y-0.5">
            <button type="button" className="group inline-flex items-center gap-1" onClick={() => setEditing({ kind: "status", row: r, value: r.status, other: r.statusOther ?? "" })}>
              <StatusBadge status={r.status} other={r.statusOther} />
              <Pencil className="h-3 w-3 text-gray-300 group-hover:text-gray-600" />
            </button>
            {notIssued && (
              <div className="text-[11px] text-amber-700" title="Status says Dispatched but stock was not issued for every line">
                {r.summary.outstanding} pcs not issued from stock
              </div>
            )}
          </div>
        );
      },
    },
    {
      id: "transport",
      header: "Mode of Transport",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <button type="button" className="group inline-flex max-w-[12rem] items-center gap-1 text-left text-sm" onClick={() => setEditing({ kind: "transport", row: r, value: { transportMode: r.transportMode, trackingNumber: r.trackingNumber, handPersonName: r.handPersonName, transportOther: r.transportOther } })}>
            <Truck className="h-3.5 w-3.5 shrink-0 text-gray-400" />
            <span className="truncate">{transportSummary(r)}</span>
            <Pencil className="h-3 w-3 shrink-0 text-gray-300 group-hover:text-gray-600" />
          </button>
        );
      },
    },
    {
      accessorKey: "remarks",
      header: "Remarks",
      cell: ({ row }) => (
        <button type="button" className="group flex max-w-[14rem] items-start gap-1 text-left text-xs text-gray-600" onClick={() => setEditing({ kind: "remarks", row: row.original, value: row.original.remarks ?? "" })}>
          <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300 group-hover:text-gray-600" />
          <span className="line-clamp-2">{row.original.remarks || <span className="text-gray-300">Add remarks</span>}</span>
        </button>
      ),
    },
    {
      id: "source",
      header: "Source",
      cell: ({ row }) =>
        row.original.source === "UPLOAD" ? (
          <Link href={row.original.upload ? `/uploads/history/${row.original.upload.id}` : "#"} title={row.original.upload?.fileName}>
            <Badge tone="gray">
              <FileSpreadsheet className="h-3 w-3" /> Excel
            </Badge>
          </Link>
        ) : (
          <Badge tone="gray">Form</Badge>
        ),
    },
    { accessorKey: "createdAt", header: () => <SortHeader label="Received" sortKey="createdAt" defaultDir="desc" />, meta: { label: "Received" }, cell: ({ row }) => <span className="whitespace-nowrap text-xs text-gray-500">{formatDateTime(row.original.createdAt)}</span> },
  ];

  const saveEditing = async () => {
    if (!editing) return;
    let ok = false;
    if (editing.kind === "status") {
      if (editing.value === "OTHER" && !editing.other.trim()) return toast.error("Describe the status");
      ok = await patch(editing.row.id, { status: editing.value, statusOther: editing.value === "OTHER" ? editing.other : null });
    } else if (editing.kind === "transport") {
      if (editing.value.transportMode === "OTHER" && !editing.value.transportOther?.trim()) return toast.error("Describe the transport method");
      ok = await patch(editing.row.id, { ...editing.value });
    } else ok = await patch(editing.row.id, { remarks: editing.value });
    if (ok) setEditing(null);
  };

  return (
    <>
      <DataTable
        storageKey="requests"
        columns={columns}
        data={rows}
        getRowId={(r) => r.id}
        renderSubRow={(row) => (
          <div className="space-y-2">
            <ItemsAvailabilityTable items={row.original.items} />
            <div className="flex justify-end">
              <Link href={`/requests/${row.original.id}`} className="btn-secondary btn-sm">
                Open request · edit lines · dispatch
              </Link>
            </div>
          </div>
        )}
        toolbar={
          <>
            <SearchBox placeholder="Request ID, customer, salesperson, colour, tracking…" className="sm:w-80" />
            <FilterSelect paramKey="status" placeholder="All statuses" options={REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABEL[s] }))} />
            <FilterSelect
              paramKey="availability"
              placeholder="Any availability"
              options={[
                { value: "AVAILABLE", label: "Fully available" },
                { value: "PARTIAL", label: "Partially available" },
                { value: "UNAVAILABLE", label: "Not available" },
                { value: "SHORT", label: "Has a shortage" },
                { value: "ISSUED", label: "Fully issued" },
              ]}
            />
            <FilterSelect paramKey="transport" placeholder="Any transport" options={TRANSPORT_MODES.map((m) => ({ value: m, label: TRANSPORT_MODE_LABEL[m] }))} />
            <FilterSelect paramKey="salesperson" placeholder="All salespersons" options={salespersons.map((s) => ({ value: s, label: s }))} />
            <FilterSelect paramKey="source" placeholder="Any source" options={[{ value: "UPLOAD", label: "Excel upload" }, { value: "FORM", label: "Form" }]} />
            <DateFilter paramKey="from" label="From" />
            <DateFilter paramKey="to" label="To" />
            <ClearFilters keys={["q", "status", "availability", "transport", "salesperson", "source", "from", "to", "sort", "dir"]} />
          </>
        }
        footer={<Pagination page={page} pageSize={pageSize} total={total} />}
        empty={
          <div className="p-10 text-center text-sm text-gray-500">
            No requests match. <Link href="/uploads" className="text-brand hover:underline">Upload a request sheet</Link> or <Link href="/request-form" className="text-brand hover:underline">enter one</Link>.
          </div>
        }
      />

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="sm"
        title={editing ? `${editing.row.requestNo} — ${editing.kind === "status" ? "Live Status" : editing.kind === "transport" ? "Mode of Transport" : "Remarks"}` : ""}
        description={editing?.row.customerName}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={saveEditing} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        {editing?.kind === "status" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {REQUEST_STATUSES.map((s) => (
                <label key={s} className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-50">
                  <input type="radio" name="status" checked={editing.value === s} onChange={() => setEditing({ ...editing, value: s })} />
                  {REQUEST_STATUS_LABEL[s]}
                </label>
              ))}
            </div>
            {editing.value === "OTHER" && <input className="input" placeholder="Custom status, e.g. On hold" value={editing.other} onChange={(e) => setEditing({ ...editing, other: e.target.value })} autoFocus />}
            {editing.value === "DISPATCHED" && editing.row.summary.outstanding > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Changing the status does not deduct stock. To deduct the {editing.row.summary.outstanding} pcs still to issue, record a dispatch on the request page.
              </p>
            )}
          </div>
        )}
        {editing?.kind === "transport" && <TransportFields compact value={editing.value} onChange={(v) => setEditing({ ...editing, value: v })} />}
        {editing?.kind === "remarks" && (
          <textarea className="input min-h-[120px]" value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} autoFocus placeholder="Observations, sample details, follow-ups…" />
        )}
      </Modal>
    </>
  );
}

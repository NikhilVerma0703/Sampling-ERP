"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, ExternalLink, FileSpreadsheet, Layers, MessageSquareText, PenLine, Pencil, Trash2, Truck } from "lucide-react";
import { patchRequestAction, requestEditOptionsAction } from "@/app/actions/requests";
import { AvailabilityBadge, Badge, StatusBadge } from "@/components/ui/basics";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { DateFilter, FilterForm, FilterSelect, Pagination, SearchBox, SortHeader } from "@/components/ui/ListControls";
import { Modal } from "@/components/ui/Modal";
import { REQUEST_STATUSES, REQUEST_STATUS_LABEL, STATUS_NOT_SET, TRANSPORT_MODES, TRANSPORT_MODE_LABEL, type RequestStatusName } from "@/lib/domain/constants";
import { formatDateTime, formatDay } from "@/lib/domain/dates";
import { analyseStock, type StockLine } from "@/lib/domain/stock-options";
import type { RequestListRow } from "@/lib/server/requests";
import { DeleteRequestDialog, type DeletableRequest } from "./DeleteRequestDialog";
import { EditRequestDialog, type EditableRequest, type EditOptions } from "./EditRequestDialog";
import { ItemsAvailabilityTable } from "./ItemsAvailabilityTable";
import { TransportFields, transportSummary, type TransportValue } from "./TransportFields";

type Editing =
  | { kind: "status"; row: RequestListRow; value: RequestStatusName | null; other: string }
  | { kind: "transport"; row: RequestListRow; value: TransportValue }
  | { kind: "remarks"; row: RequestListRow; value: string };

const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

function toEditable(r: RequestListRow): EditableRequest {
  return {
    id: r.id,
    requestNo: r.requestNo,
    requestDate: r.requestDate,
    customerName: r.customerName,
    salesperson: r.salesperson,
    status: r.status,
    statusOther: r.statusOther,
    transport: { transportMode: r.transportMode, trackingNumber: r.trackingNumber, handPersonName: r.handPersonName, transportOther: r.transportOther },
    remarks: r.remarks,
    items: r.items.map((i) => ({ id: i.id, colourId: i.colourId, size: i.size, thickness: i.thickness, finish: i.finish, remarks: i.remarks, requested: i.availability.requested, issued: i.availability.issued })),
  };
}

const toDeletable = (r: RequestListRow): DeletableRequest => ({
  id: r.id,
  requestNo: r.requestNo,
  customerName: r.customerName,
  lines: r.items.length,
  requested: r.summary.requested,
  issued: r.summary.issued,
});

// Pinned while the table scrolls sideways: expand + S.No + Request ID on the left, Actions on the right.
const W_EXPAND = 40;
const W_SNO = 52;

export function RequestsTable({
  rows,
  total,
  page,
  pageSize,
  salespersons,
  stockLines,
}: {
  rows: RequestListRow[];
  total: number;
  page: number;
  pageSize: number;
  salespersons: string[];
  /** Live stock of every specification of the colours on this page. */
  stockLines: StockLine[];
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [editRow, setEditRow] = useState<RequestListRow | null>(null);
  const [deleteRow, setDeleteRow] = useState<RequestListRow | null>(null);
  // Colours and spec lists for the Edit dialog: fetched the first time it opens, not on every list load.
  const [options, setOptions] = useState<EditOptions | null>(null);

  // A request just added with Add Manual Request (?new=<id>): highlighted at the top. The
  // parameter is taken off the address straight away, so sorting, filtering or a reload
  // don't carry it along.
  const searchParams = useSearchParams();
  const [justAdded] = useState(() => searchParams.get("new"));
  useEffect(() => {
    if (!justAdded) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
  }, [justAdded]);

  const openEdit = (r: RequestListRow) => {
    setEditRow(r);
    if (!options) {
      requestEditOptionsAction()
        .then(setOptions)
        .catch(() => toast.error("Couldn't load the colour list. Close the dialog and try again."));
    }
  };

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

  // Per request: lines whose exact spec is short while the same colour is in stock in other specs.
  const alternativesFor = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const n = r.items.filter(
        (i) =>
          analyseStock(
            {
              colourId: i.colourId,
              size: { value: i.size, key: i.sizeKey },
              thickness: { value: i.thickness, key: i.thicknessKey },
              finish: { value: i.finish, key: i.finishKey },
              quantity: i.availability.requested,
              issued: i.availability.issued,
            },
            stockLines,
          ).showAlternatives,
      ).length;
      if (n) map.set(r.id, n);
    }
    return map;
  }, [rows, stockLines]);

  // Row number across pages; each request's colour lines are numbered under it (3.1, 3.2 …).
  const sno = (index: number) => (page - 1) * pageSize + index + 1;

  const columns: ColumnDef<RequestListRow, unknown>[] = [
    {
      id: "expand",
      header: ({ table }) => (
        <button
          type="button"
          onClick={table.getToggleAllRowsExpandedHandler()}
          className="rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
          aria-label={table.getIsAllRowsExpanded() ? "Hide all colour lines" : "Show all colour lines"}
          title={table.getIsAllRowsExpanded() ? "Hide all colour lines" : "Show all colour lines"}
        >
          {table.getIsAllRowsExpanded() ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
      ),
      enableHiding: false,
      meta: { className: "px-2 text-center", width: W_EXPAND, pin: { side: "left", offset: 0 } },
      cell: ({ row }) => (
        <button
          type="button"
          onClick={row.getToggleExpandedHandler()}
          className="rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-800"
          aria-label={row.getIsExpanded() ? "Hide colour lines" : "Show colour lines"}
          aria-expanded={row.getIsExpanded()}
        >
          {row.getIsExpanded() ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
      ),
    },
    {
      id: "sno",
      header: "S.No",
      enableHiding: false,
      meta: { className: "px-2 text-center", width: W_SNO, pin: { side: "left", offset: W_EXPAND } },
      cell: ({ row }) => <span className="text-xs font-semibold tabular-nums text-gray-500">{sno(row.index)}</span>,
    },
    {
      accessorKey: "requestNo",
      header: () => <SortHeader label="Request ID" sortKey="requestNo" defaultDir="desc" />,
      meta: { label: "Request ID", pin: { side: "left", offset: W_EXPAND + W_SNO, edge: true } },
      enableHiding: false,
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5">
          <Link href={`/requests/${row.original.id}`} className="request-link group" title={`Open ${row.original.requestNo}: full details, availability and dispatches`}>
            {row.original.requestNo}
            <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          {row.original.id === justAdded && <Badge tone="green">New</Badge>}
        </span>
      ),
    },
    {
      accessorKey: "requestDate",
      header: () => <SortHeader label="Request Date" sortKey="requestDate" defaultDir="desc" />,
      meta: { label: "Request Date" },
      cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatDay(row.original.requestDate)}</span>,
    },
    {
      accessorKey: "customerName",
      header: () => <SortHeader label="Customer" sortKey="customerName" />,
      meta: { label: "Customer", className: "min-w-[10rem] max-w-[15rem]" },
      cell: ({ row }) => <span className="font-medium text-gray-900">{row.original.customerName}</span>,
    },
    {
      accessorKey: "salesperson",
      header: () => <SortHeader label="Requested By" sortKey="salesperson" />,
      meta: { label: "Requested By" },
      cell: ({ row }) => <span className="whitespace-nowrap">{row.original.salesperson}</span>,
    },
    {
      id: "colours",
      header: "Colour Entries",
      meta: { className: "min-w-[11rem]" },
      cell: ({ row }) => {
        const items = row.original.items;
        const names = Array.from(new Set(items.map((i) => i.colourName)));
        return (
          <button type="button" className="block max-w-[13rem] text-left" onClick={row.getToggleExpandedHandler()} title={`${names.join(", ")}\n\nClick to ${row.getIsExpanded() ? "hide" : "show"} the colour lines`}>
            <span className="block text-xs font-semibold text-gray-700">
              {plural(names.length, "colour")} · {plural(items.length, "line")}
            </span>
            <span className="block truncate text-xs text-gray-500">{names.join(", ")}</span>
          </button>
        );
      },
    },
    {
      id: "qty",
      header: () => (
        <span title="Pieces requested / pieces issued from stock">
          Qty <span className="font-normal normal-case text-gray-400">req / issued</span>
        </span>
      ),
      meta: { label: "Qty (req / issued)", className: "num" },
      cell: ({ row }) => {
        const s = row.original.summary;
        return (
          <span className="whitespace-nowrap tabular-nums">
            <b className="font-semibold text-gray-900">{s.requested.toLocaleString("en-IN")}</b>
            <span className="text-gray-300"> / </span>
            <span className={s.issued > 0 && s.issued >= s.requested ? "font-medium text-emerald-700" : "text-gray-500"}>{s.issued.toLocaleString("en-IN")}</span>
          </span>
        );
      },
    },
    {
      id: "availability",
      header: "Availability",
      cell: ({ row }) => {
        const s = row.original.summary;
        return (
          <div className="space-y-0.5 whitespace-nowrap">
            <AvailabilityBadge state={s.state} />
            {s.shortage > 0 && <div className="text-xs font-medium text-red-600">Short {s.shortage.toLocaleString("en-IN")} pcs</div>}
            {alternativesFor.get(row.original.id) && (
              <button
                type="button"
                onClick={() => row.toggleExpanded(true)}
                className="inline-flex items-center gap-1 rounded bg-amber-50 px-1 text-[11px] font-bold text-amber-800 ring-1 ring-inset ring-amber-300 hover:bg-amber-100"
                title="Same-colour alternatives are in stock for short lines. Click to see the lines."
              >
                <Layers className="h-3 w-3" /> Alternatives for {plural(alternativesFor.get(row.original.id)!, "line")}
              </button>
            )}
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
            <button
              type="button"
              className="group inline-flex items-center gap-1 whitespace-nowrap rounded px-0.5 hover:bg-gray-100"
              title="Change Live Status"
              onClick={() => setEditing({ kind: "status", row: r, value: r.status, other: r.statusOther ?? "" })}
            >
              {r.status ? <StatusBadge status={r.status} other={r.statusOther} className="max-w-[9.5rem]" /> : <span className="text-xs text-gray-400 group-hover:text-gray-600">Set status</span>}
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
        const text = transportSummary(r);
        const empty = !r.transportMode;
        return (
          <button
            type="button"
            className="group inline-flex max-w-[10rem] items-center gap-1 rounded px-0.5 text-left text-sm hover:bg-gray-100"
            title={empty ? "Set Mode of Transport" : `${text} — click to change`}
            onClick={() => setEditing({ kind: "transport", row: r, value: { transportMode: r.transportMode, trackingNumber: r.trackingNumber, handPersonName: r.handPersonName, transportOther: r.transportOther } })}
          >
            <Truck className="h-3.5 w-3.5 shrink-0 text-gray-400" />
            <span className={empty ? "text-xs text-gray-400 group-hover:text-gray-600" : "truncate"}>{empty ? "Set transport" : text}</span>
            <Pencil className="h-3 w-3 shrink-0 text-gray-300 group-hover:text-gray-600" />
          </button>
        );
      },
    },
    {
      accessorKey: "remarks",
      header: "Remarks",
      cell: ({ row }) => (
        <button
          type="button"
          className="group flex max-w-[14rem] items-start gap-1 rounded px-0.5 text-left text-xs text-gray-600 hover:bg-gray-100"
          title={row.original.remarks ? `${row.original.remarks}\n\nClick to edit` : "Add remarks"}
          onClick={() => setEditing({ kind: "remarks", row: row.original, value: row.original.remarks ?? "" })}
        >
          <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-300 group-hover:text-gray-600" />
          <span className="line-clamp-2">{row.original.remarks || <span className="text-gray-400 group-hover:text-gray-600">Add remarks</span>}</span>
        </button>
      ),
    },
    {
      id: "source",
      header: "Source",
      cell: ({ row }) =>
        row.original.source === "UPLOAD" ? (
          <Link href={row.original.upload ? `/uploads/history/${row.original.upload.id}` : "#"} title={row.original.upload ? `Uploaded file: ${row.original.upload.fileName}` : undefined}>
            <Badge tone="gray">
              <FileSpreadsheet className="h-3 w-3" /> Excel
            </Badge>
          </Link>
        ) : (
          <Badge tone="gray" title="Entered by hand: Add Manual Request or the Request Form">
            <PenLine className="h-3 w-3" /> Manual
          </Badge>
        ),
    },
    {
      accessorKey: "createdAt",
      header: () => <SortHeader label="Received" sortKey="createdAt" defaultDir="desc" isDefault />,
      meta: { label: "Received" },
      cell: ({ row }) => {
        const [day, time] = formatDateTime(row.original.createdAt).split(", ");
        return (
          <span className="block whitespace-nowrap text-xs tabular-nums leading-snug">
            <span className="block text-gray-700">{day}</span>
            <span className="block text-gray-400">{time}</span>
          </span>
        );
      },
    },
    {
      id: "actions",
      header: () => <span className="block text-center">Actions</span>,
      enableHiding: false,
      meta: { className: "px-2", pin: { side: "right", offset: 0, edge: true } },
      cell: ({ row }) => (
        <div className="flex items-center justify-center gap-1.5">
          <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(row.original)} title={`Edit ${row.original.requestNo}`}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
          <button
            type="button"
            className="btn btn-sm border border-red-200 bg-white text-red-600 hover:border-red-300 hover:bg-red-50"
            onClick={() => setDeleteRow(row.original)}
            title={`Delete ${row.original.requestNo}`}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      ),
    },
  ];

  const saveEditing = async () => {
    if (!editing) return;
    let ok = false;
    if (editing.kind === "status") {
      if (!editing.value) return toast.error("Pick a status");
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
        grid
        stickyHeader
        columns={columns}
        data={rows}
        getRowId={(r) => r.id}
        rowClassName={(r) => (r.id === justAdded ? "bg-emerald-50 hover:bg-emerald-100" : undefined)}
        renderSubRow={(row) => (
          <div className="space-y-2">
            <ItemsAvailabilityTable items={row.original.items} numberPrefix={String(sno(row.index))} stockLines={stockLines} hideOpenDemand />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(row.original)}>
                <Pencil className="h-3.5 w-3.5" /> Edit request
              </button>
              <Link href={`/requests/${row.original.id}`} className="btn-secondary btn-sm">
                <ExternalLink className="h-3.5 w-3.5" /> Open request · record dispatch
              </Link>
            </div>
          </div>
        )}
        toolbar={
          <FilterForm keys={["q", "status", "availability", "transport", "salesperson", "source", "from", "to"]} clearAlso={["sort", "dir"]}>
            <SearchBox placeholder="Request ID, customer, requested by, colour, tracking…" className="sm:w-80" />
            <FilterSelect paramKey="status" placeholder="All statuses" options={[{ value: STATUS_NOT_SET, label: "Not set" }, ...REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABEL[s] }))]} />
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
            <FilterSelect paramKey="salesperson" placeholder="Requested By: all" options={salespersons.map((s) => ({ value: s, label: s }))} />
            <FilterSelect paramKey="source" placeholder="Any source" options={[{ value: "UPLOAD", label: "Excel upload" }, { value: "FORM", label: "Manual entry" }]} />
            <DateFilter paramKey="from" label="From" />
            <DateFilter paramKey="to" label="To" />
          </FilterForm>
        }
        footer={<Pagination page={page} pageSize={pageSize} total={total} />}
        empty={
          <div className="p-10 text-center text-sm text-gray-500">
            No requests match. <Link href="/uploads" className="text-brand hover:underline">Upload a request sheet</Link> or <Link href="/request-form" className="text-brand hover:underline">enter one</Link>.
          </div>
        }
      />

      {editRow && <EditRequestDialog key={editRow.id} request={toEditable(editRow)} options={options} onClose={() => setEditRow(null)} onDelete={() => { setDeleteRow(editRow); setEditRow(null); }} />}
      {deleteRow && <DeleteRequestDialog key={deleteRow.id} request={toDeletable(deleteRow)} onClose={() => setDeleteRow(null)} />}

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

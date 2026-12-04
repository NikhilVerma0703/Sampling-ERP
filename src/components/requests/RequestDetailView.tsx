"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FileText, PackageCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { addItemsAction, deleteItemAction, deleteRequestAction, updateItemAction, updateRequestAction } from "@/app/actions/requests";
import { ColourPicker } from "@/components/colours/ColourPicker";
import type { PickerColour } from "@/components/colours/colour-search";
import { AvailabilityBadge, Badge, Card, Field, StatusBadge } from "@/components/ui/basics";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { AVAILABILITY_LABEL } from "@/lib/domain/availability";
import { REQUEST_STATUSES, REQUEST_STATUS_LABEL, type RequestStatusName } from "@/lib/domain/constants";
import { formatDateTime, formatDay } from "@/lib/domain/dates";
import type { StockLine } from "@/lib/domain/stock-options";
import type { RequestItemView } from "@/lib/server/requests";
import { DispatchDialog } from "./DispatchDialog";
import { ItemsAvailabilityTable } from "./ItemsAvailabilityTable";
import type { SpecLists } from "./RequestForm";
import { SpecSelect } from "./SpecSelect";
import { TransportFields, transportSummary, type TransportValue } from "./TransportFields";

export type DetailProps = {
  request: {
    id: string;
    requestNo: string;
    requestDate: string;
    customerName: string;
    salesperson: string;
    source: "FORM" | "UPLOAD";
    upload: { id: string; fileName: string } | null;
    status: RequestStatusName;
    statusOther: string | null;
    transport: TransportValue;
    remarks: string | null;
    createdAt: string;
    items: (RequestItemView & { otherDemand: number; otherRequests: number })[];
    summary: { lines: number; requested: number; issued: number; outstanding: number; shortage: number; state: "ISSUED" | "AVAILABLE" | "PARTIAL" | "UNAVAILABLE"; counts: Record<string, number> };
    dispatches: { id: string; dispatchNo: string; dispatchDate: string; transport: string; remarks: string | null; pieces: number; lines: { label: string; quantity: number }[] }[];
    history: { id: string; action: string; changes: unknown; createdAt: string }[];
    stockLines: StockLine[];
    stockCheckedAt: string;
  };
  colours: PickerColour[];
  specs: SpecLists;
};

type LineForm = { colourId: string; size: string; thickness: string; finish: string; quantity: string; remarks: string };

export function RequestDetailView({ request: r, colours, specs }: DetailProps) {
  const router = useRouter();
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [lineEdit, setLineEdit] = useState<{ item: RequestItemView | null; form: LineForm } | null>(null);
  const [lineDelete, setLineDelete] = useState<RequestItemView | null>(null);
  const [busy, setBusy] = useState(false);
  const canDispatch = r.items.some((i) => i.availability.outstanding > 0 && i.availability.available > 0);

  const saveLine = async () => {
    if (!lineEdit) return;
    const f = lineEdit.form;
    setBusy(true);
    const res = lineEdit.item
      ? await updateItemAction(lineEdit.item.id, { ...f, quantity: f.quantity })
      : await addItemsAction({ requestId: r.id, lines: [{ ...f, quantity: f.quantity }] });
    setBusy(false);
    if (!res.ok) {
      const fe = res.fieldErrors ? Object.values(res.fieldErrors)[0] : null;
      return toast.error(fe ? `${res.error} ${fe}` : res.error);
    }
    toast.success(res.message);
    setLineEdit(null);
  };

  const removeLine = async () => {
    if (!lineDelete) return;
    setBusy(true);
    const res = await deleteItemAction(lineDelete.id);
    setBusy(false);
    setLineDelete(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message);
  };

  const removeRequest = async () => {
    setBusy(true);
    const res = await deleteRequestAction(r.id);
    setBusy(false);
    if (!res.ok) {
      setDeleteOpen(false);
      return toast.error(res.error);
    }
    toast.success(res.message);
    router.push("/requests");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={r.status} other={r.statusOther} />
        <AvailabilityBadge state={r.summary.state} />
        {r.summary.shortage > 0 && <Badge tone="red">Short {r.summary.shortage.toLocaleString("en-IN")} pcs</Badge>}
        {r.status === "DISPATCHED" && r.summary.outstanding > 0 && (
          <Badge tone="amber" title="Status says Dispatched but not every line was issued from stock">
            {r.summary.outstanding} pcs not issued from stock
          </Badge>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" /> Edit request
          </button>
          <button type="button" className="btn-primary" onClick={() => setDispatchOpen(true)} disabled={!canDispatch} title={canDispatch ? "" : "Nothing can be issued: lines are fully issued or out of stock"}>
            <PackageCheck className="h-4 w-4" /> Record dispatch
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Mini label="Colour lines" value={r.summary.lines} />
        <Mini label="Requested" value={r.summary.requested} />
        <Mini label="Issued" value={r.summary.issued} />
        <Mini label="Still to issue" value={r.summary.outstanding} />
        <Mini label="Shortage" value={r.summary.shortage} danger={r.summary.shortage > 0} />
      </div>

      <div className="grid gap-5 2xl:grid-cols-3">
        <Card title="Request details" className="2xl:col-span-1">
          <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 md:grid-cols-[8rem_1fr_8rem_1fr] 2xl:grid-cols-[8rem_1fr] text-sm">
            <dt className="text-gray-500">Request ID</dt>
            <dd className="font-semibold">{r.requestNo}</dd>
            <dt className="text-gray-500">Request date</dt>
            <dd>{formatDay(r.requestDate)}</dd>
            <dt className="text-gray-500">Customer</dt>
            <dd className="font-medium">
              <Link href={`/history?customer=${encodeURIComponent(r.customerName)}`} className="hover:text-brand hover:underline" title="All requests of this customer">
                {r.customerName}
              </Link>
            </dd>
            <dt className="text-gray-500">Salesperson</dt>
            <dd>
              <Link href={`/history?salesperson=${encodeURIComponent(r.salesperson)}`} className="hover:text-brand hover:underline" title="All requests of this salesperson">
                {r.salesperson}
              </Link>
            </dd>
            <dt className="text-gray-500">Live status</dt>
            <dd>
              <StatusBadge status={r.status} other={r.statusOther} />
            </dd>
            <dt className="text-gray-500">Transport</dt>
            <dd>{transportSummary(r.transport)}</dd>
            <dt className="text-gray-500">Source</dt>
            <dd>
              {r.source === "UPLOAD" && r.upload ? (
                <Link href={`/uploads/history/${r.upload.id}`} className="text-brand hover:underline">
                  {r.upload.fileName}
                </Link>
              ) : (
                "Entered in form"
              )}
            </dd>
            <dt className="text-gray-500">Received</dt>
            <dd>{formatDateTime(r.createdAt)}</dd>
            <dt className="text-gray-500">Remarks</dt>
            <dd className="whitespace-pre-wrap">{r.remarks || "—"}</dd>
          </dl>
        </Card>

        <Card
          title="Availability by colour"
          className="2xl:col-span-2"
          actions={
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setLineEdit({ item: null, form: { colourId: "", size: "", thickness: "", finish: "", quantity: "", remarks: "" } })}
            >
              <Plus className="h-3.5 w-3.5" /> Add line
            </button>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            {(["AVAILABLE", "PARTIAL", "UNAVAILABLE", "ISSUED"] as const).map((s) =>
              r.summary.counts[s] ? (
                <span key={s} className="inline-flex items-center gap-1">
                  <AvailabilityBadge state={s} /> {r.summary.counts[s]} line(s)
                </span>
              ) : null,
            )}
            <span className="text-gray-400">· Recalculated from live stock on every view</span>
          </div>
          <ItemsAvailabilityTable
            items={r.items}
            stockLines={r.stockLines}
            actions={(i) => (
              <span className="inline-flex gap-1">
                <button
                  type="button"
                  className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  title="Edit line"
                  onClick={() =>
                    setLineEdit({ item: i, form: { colourId: i.colourId, size: i.size, thickness: i.thickness, finish: i.finish, quantity: String(i.availability.requested), remarks: i.remarks ?? "" } })
                  }
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                  title={i.availability.issued > 0 ? "Issued lines can't be removed" : "Remove line"}
                  disabled={i.availability.issued > 0 || r.items.length <= 1}
                  onClick={() => setLineDelete(i)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
          />
        </Card>
      </div>

      <Card title={`Dispatches (${r.dispatches.length})`}>
        {r.dispatches.length === 0 ? (
          <p className="text-sm text-gray-500">No samples issued yet. Stock is deducted only when a dispatch is recorded here.</p>
        ) : (
          <div className="space-y-3">
            {r.dispatches.map((d) => (
              <div key={d.id} className="rounded-lg border border-gray-200 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{d.dispatchNo}</span>
                  <span className="text-gray-500">{formatDay(d.dispatchDate)}</span>
                  <span className="text-gray-500">· {d.transport}</span>
                  <Badge tone="blue">−{d.pieces} pcs</Badge>
                  <a href={`/api/dispatches/${d.id}/pdf`} target="_blank" className="btn-ghost btn-sm ml-auto" rel="noreferrer">
                    <FileText className="h-3.5 w-3.5" /> Dispatch slip (PDF)
                  </a>
                </div>
                <ul className="mt-1.5 grid gap-x-6 text-xs text-gray-600 sm:grid-cols-2">
                  {d.lines.map((l) => (
                    <li key={l.label} className="flex justify-between border-b border-dashed border-gray-100 py-0.5">
                      <span>{l.label}</span>
                      <span className="tabular-nums">{l.quantity}</span>
                    </li>
                  ))}
                </ul>
                {d.remarks && <p className="mt-1 text-xs text-gray-500">{d.remarks}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Status & change history (oldest first)">
        {r.history.length === 0 ? (
          <p className="text-sm text-gray-500">No changes yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {r.history.map((h) => (
              <li key={h.id} className="flex gap-3">
                <span className="w-40 shrink-0 text-xs text-gray-500">{formatDateTime(h.createdAt)}</span>
                <span className="w-36 shrink-0 font-medium">{ACTION_LABEL[h.action] ?? h.action.replace(/-/g, " ")}</span>
                <span className="min-w-0 break-words text-xs text-gray-500">{describeChanges(h.changes)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-gray-400">
          Ledger entries for this request:{" "}
          <Link href={`/inventory/transactions?q=${r.requestNo}`} className="text-brand hover:underline">
            stock transactions
          </Link>
        </p>
      </Card>

      <DispatchDialog open={dispatchOpen} onClose={() => setDispatchOpen(false)} requestId={r.id} requestNo={r.requestNo} items={r.items} transport={r.transport} />
      {editOpen && <EditRequestDialog request={r} onClose={() => setEditOpen(false)} onDelete={() => { setEditOpen(false); setDeleteOpen(true); }} />}

      <Modal
        open={!!lineEdit}
        onClose={() => setLineEdit(null)}
        size="md"
        title={lineEdit?.item ? `Edit line ${lineEdit.item.lineNo}` : "Add line"}
        description={lineEdit?.item && lineEdit.item.availability.issued > 0 ? `${lineEdit.item.availability.issued} pcs already issued: colour and specification are locked, quantity can't go below that.` : undefined}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setLineEdit(null)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={saveLine} disabled={busy}>
              Save line
            </button>
          </>
        }
      >
        {lineEdit && (
          <LineEditor
            value={lineEdit.form}
            onChange={(form) => setLineEdit({ ...lineEdit, form })}
            colours={colours}
            specs={specs}
            locked={!!lineEdit.item && lineEdit.item.availability.issued > 0}
          />
        )}
      </Modal>
      <ConfirmDialog
        open={!!lineDelete}
        onClose={() => setLineDelete(null)}
        onConfirm={removeLine}
        busy={busy}
        danger
        title="Remove line?"
        confirmLabel="Remove"
        message={lineDelete && `${lineDelete.colourName} · ${lineDelete.size} · ${lineDelete.thickness} · ${lineDelete.finish} (${lineDelete.availability.requested} pcs) will be removed from ${r.requestNo}.`}
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={removeRequest}
        busy={busy}
        danger
        title={`Delete ${r.requestNo}?`}
        confirmLabel="Delete request"
        message="The request and its colour lines will be permanently deleted. Requests with recorded dispatches can't be deleted."
      />
    </div>
  );
}

function Mini({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${danger ? "text-red-600" : "text-gray-900"}`}>{value.toLocaleString("en-IN")}</div>
    </div>
  );
}

function LineEditor({ value, onChange, colours, specs, locked }: { value: LineForm; onChange: (v: LineForm) => void; colours: PickerColour[]; specs: SpecLists; locked: boolean }) {
  const set = (p: Partial<LineForm>) => onChange({ ...value, ...p });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Colour" required className="sm:col-span-2">
        {locked ? <input className="input" disabled value={colours.find((c) => c.id === value.colourId)?.name ?? ""} /> : <ColourPicker colours={colours} value={value.colourId} onChange={(id) => set({ colourId: id })} />}
      </Field>
      <Field label="Size (inches)" required>
        {locked ? <input className="input" disabled value={value.size} /> : <SpecSelect options={specs.sizes} value={value.size} onChange={(v) => set({ size: v })} placeholder="Size" />}
      </Field>
      <Field label="Thickness" required>
        {locked ? <input className="input" disabled value={value.thickness} /> : <SpecSelect options={specs.thicknesses} value={value.thickness} onChange={(v) => set({ thickness: v })} placeholder="Thickness" />}
      </Field>
      <Field label="Finish Type" required>
        {locked ? <input className="input" disabled value={value.finish} /> : <SpecSelect options={specs.finishes} value={value.finish} onChange={(v) => set({ finish: v })} placeholder="Finish" />}
      </Field>
      <Field label="Quantity" required>
        <input type="number" min={1} className="input text-right" value={value.quantity} onChange={(e) => set({ quantity: e.target.value })} />
      </Field>
      <Field label="Remarks" className="sm:col-span-2">
        <input className="input" value={value.remarks} onChange={(e) => set({ remarks: e.target.value })} />
      </Field>
    </div>
  );
}

function EditRequestDialog({ request: r, onClose, onDelete }: { request: DetailProps["request"]; onClose: () => void; onDelete: () => void }) {
  const [v, setV] = useState({
    requestDate: r.requestDate,
    customerName: r.customerName,
    salesperson: r.salesperson,
    status: r.status,
    statusOther: r.statusOther ?? "",
    transport: r.transport,
    remarks: r.remarks ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const res = await updateRequestAction(r.id, { ...v, ...v.transport, transport: undefined });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {});
      return toast.error(res.error);
    }
    toast.success(res.message);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Edit ${r.requestNo}`}
      description="Request-level information. Colour lines are edited in the availability table."
      footer={
        <>
          <button type="button" className="btn-ghost mr-auto text-red-600 hover:bg-red-50" onClick={onDelete}>
            <Trash2 className="h-4 w-4" /> Delete request
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Request date" required error={errors.requestDate}>
            <input type="date" className="input" value={v.requestDate} onChange={(e) => setV({ ...v, requestDate: e.target.value })} />
          </Field>
          <Field label="Customer Name" required error={errors.customerName}>
            <input className="input" value={v.customerName} onChange={(e) => setV({ ...v, customerName: e.target.value })} />
          </Field>
          <Field label="Salesperson" required error={errors.salesperson}>
            <input className="input" value={v.salesperson} onChange={(e) => setV({ ...v, salesperson: e.target.value })} />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Live Status" error={errors.status}>
            <select className="input" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as RequestStatusName })}>
              {REQUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {REQUEST_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </Field>
          {v.status === "OTHER" && (
            <Field label="Custom status" required error={errors.statusOther}>
              <input className="input" value={v.statusOther} onChange={(e) => setV({ ...v, statusOther: e.target.value })} />
            </Field>
          )}
        </div>
        <TransportFields value={v.transport} onChange={(t) => setV({ ...v, transport: t })} errors={errors} />
        <Field label="Remarks" error={errors.remarks}>
          <textarea className="input min-h-[90px]" value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

const ACTION_LABEL: Record<string, string> = {
  create: "Request created",
  update: "Request updated",
  dispatch: "Dispatch recorded",
  "edit-line": "Line edited",
  "add-lines": "Lines added",
  "remove-line": "Line removed",
};

const FIELD_LABEL: Record<string, string> = {
  status: "Live status",
  statusOther: "Status detail",
  transportMode: "Transport",
  trackingNumber: "Tracking no.",
  handPersonName: "Handed to",
  transportOther: "Transport detail",
  remarks: "Remarks",
  requestDate: "Request date",
  customerName: "Customer",
  salesperson: "Salesperson",
  requestNo: "Request ID",
  source: "Source",
  lines: "Lines",
  dispatchNo: "Dispatch",
  pieces: "Pieces",
  line: "Line",
  count: "Lines",
  colour: "Colour",
  quantity: "Quantity",
};

const VALUE_LABEL: Record<string, string> = {
  ...REQUEST_STATUS_LABEL,
  COURIER: "Courier",
  BY_HAND: "By hand",
  CONTAINER: "Container",
  FORM: "Request form",
  UPLOAD: "Excel upload",
};

function describeChanges(c: unknown): string {
  if (!c || typeof c !== "object") return "";
  const o = c as Record<string, unknown>;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    // Older dispatch entries recorded only a flag; a dispatch only ever moves a request to Dispatched.
    if (k === "statusChanged") {
      if (v === true) parts.push(`${FIELD_LABEL.status} → ${VALUE_LABEL.DISPATCHED}`);
      continue;
    }
    const label = FIELD_LABEL[k] ?? k;
    if (Array.isArray(v) && v.length === 2) parts.push(`${label}: ${fmt(v[0])} → ${fmt(v[1])}`);
    else if (k === "before" || k === "after") continue;
    else parts.push(`${label}: ${fmt(v)}`);
  }
  if (o.before && o.after) parts.push(`${fmt(o.before)} → ${fmt(o.after)}`);
  return parts.join(" · ");
}

function fmt(v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string" && v in VALUE_LABEL) return VALUE_LABEL[v];
  if (typeof v === "string" && v in AVAILABILITY_LABEL) return AVAILABILITY_LABEL[v as keyof typeof AVAILABILITY_LABEL];
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${FIELD_LABEL[k] ?? k} ${x ?? "—"}`).join(", ");
  return String(v);
}

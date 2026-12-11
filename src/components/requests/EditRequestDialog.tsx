"use client";

// Edit a whole request in one place: customer details, Live Status, transport,
// remarks and every colour line (colour, size, thickness, finish, quantity).
// Nothing is written until "Save changes"; the server then saves everything in
// one transaction or nothing at all. Stock is never moved by an edit.

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Lock, Plus, Trash2, Undo2 } from "lucide-react";
import { editRequestAction } from "@/app/actions/requests";
import { ColourPicker } from "@/components/colours/ColourPicker";
import type { PickerColour } from "@/components/colours/colour-search";
import { Field } from "@/components/ui/basics";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { REQUEST_STATUSES, REQUEST_STATUS_LABEL, type RequestStatusName } from "@/lib/domain/constants";
import { cn } from "@/lib/utils";
import type { SpecLists } from "./RequestForm";
import { SpecSelect } from "./SpecSelect";
import { TransportFields, type TransportValue } from "./TransportFields";

export type EditableRequest = {
  id: string;
  requestNo: string;
  requestDate: string;
  customerName: string;
  salesperson: string;
  status: RequestStatusName | null;
  statusOther: string | null;
  transport: TransportValue;
  remarks: string | null;
  items: { id: string; colourId: string; size: string; thickness: string; finish: string; remarks: string | null; requested: number; issued: number }[];
};

export type EditOptions = { colours: PickerColour[]; specs: SpecLists };

type Line = {
  key: string;
  id: string | null;
  colourId: string;
  size: string;
  thickness: string;
  finish: string;
  quantity: string;
  remarks: string;
  issued: number;
  /** An existing line marked for removal: kept on screen (struck through) so it can be undone. */
  removed: boolean;
};

type Form = {
  requestDate: string;
  customerName: string;
  salesperson: string;
  status: RequestStatusName | null;
  statusOther: string;
  transport: TransportValue;
  remarks: string;
  lines: Line[];
};

const pcs = (n: number) => `${n} pc${n === 1 ? "" : "s"}`;

let seq = 0;
const newKey = () => `new-${++seq}`;

function initialForm(r: EditableRequest): Form {
  return {
    requestDate: r.requestDate,
    customerName: r.customerName,
    salesperson: r.salesperson,
    status: r.status,
    statusOther: r.statusOther ?? "",
    transport: r.transport,
    remarks: r.remarks ?? "",
    lines: r.items.map((i) => ({
      key: i.id,
      id: i.id,
      colourId: i.colourId,
      size: i.size,
      thickness: i.thickness,
      finish: i.finish,
      quantity: String(i.requested),
      remarks: i.remarks ?? "",
      issued: i.issued,
      removed: false,
    })),
  };
}

/** Quick checks in the browser; the server repeats all of them (and matches specs exactly). */
function check(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.requestDate) e.requestDate = "Date is required";
  if (!f.customerName.trim()) e.customerName = "Customer Name is required";
  if (!f.salesperson.trim()) e.salesperson = "Requested By is required";
  if (f.status === "OTHER" && !f.statusOther.trim()) e.statusOther = "Describe the status";
  if (f.transport.transportMode === "OTHER" && !f.transport.transportOther?.trim()) e.transportOther = "Describe the transport method";
  const active = f.lines.filter((l) => !l.removed);
  if (active.length === 0) e.lines = "Keep at least one colour line. To remove the request completely, delete it.";
  const seen = new Map<string, number>();
  active.forEach((l, idx) => {
    const p = `lines.${idx}`;
    if (!l.colourId) e[`${p}.colourId`] = "Pick a colour";
    if (!l.size.trim()) e[`${p}.size`] = "Required";
    if (!l.thickness.trim()) e[`${p}.thickness`] = "Required";
    if (!l.finish.trim()) e[`${p}.finish`] = "Required";
    const q = Number(l.quantity);
    if (!l.quantity.trim() || !Number.isInteger(q) || q < 1) e[`${p}.quantity`] = "Whole number, at least 1";
    else if (q < l.issued) e[`${p}.quantity`] = `Min ${l.issued} (issued)`;
    if (l.colourId && l.size && l.thickness && l.finish) {
      const k = [l.colourId, l.size, l.thickness, l.finish].map((x) => x.trim().toLowerCase().replace(/\s+/g, "")).join("|");
      const twin = seen.get(k);
      if (twin !== undefined) e[`${p}.colourId`] = `Same as line ${twin + 1}`;
      else seen.set(k, idx);
    }
  });
  return e;
}

export function EditRequestDialog({
  request,
  options,
  onClose,
  onDelete,
}: {
  request: EditableRequest;
  /** Colours and spec lists; null while they load (the lines can't be edited until then). */
  options: EditOptions | null;
  onClose: () => void;
  /** Shows "Delete request" in the footer. */
  onDelete?: () => void;
}) {
  const start = useMemo(() => initialForm(request), [request]);
  const [f, setF] = useState<Form>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(start);

  const set = (patch: Partial<Form>) => setF((cur) => ({ ...cur, ...patch }));
  const setLine = (key: string, patch: Partial<Line>) => setF((cur) => ({ ...cur, lines: cur.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const active = f.lines.filter((l) => !l.removed);
  const removedCount = f.lines.length - active.length;
  const totalPcs = active.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  // Error keys follow the saved order (removed lines left out), like the server's.
  const lineIndex = new Map(active.map((l, i) => [l.key, i]));
  const lineError = (key: string, field: string) => {
    const i = lineIndex.get(key);
    return i === undefined ? undefined : errors[`lines.${i}.${field}`];
  };

  const addLine = () => {
    // A new line usually repeats the last specification, for another colour.
    const last = active[active.length - 1];
    setF((cur) => ({
      ...cur,
      lines: [...cur.lines, { key: newKey(), id: null, colourId: "", size: last?.size ?? "", thickness: last?.thickness ?? "", finish: last?.finish ?? "", quantity: "", remarks: "", issued: 0, removed: false }],
    }));
  };
  const removeLine = (l: Line) =>
    setF((cur) => ({ ...cur, lines: l.id ? cur.lines.map((x) => (x.key === l.key ? { ...x, removed: true } : x)) : cur.lines.filter((x) => x.key !== l.key) }));

  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());

  const save = async () => {
    const found = check(f);
    setErrors(found);
    if (Object.keys(found).length) return toast.error("Please correct the highlighted fields.");
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const res = await editRequestAction(request.id, {
      requestDate: f.requestDate,
      customerName: f.customerName,
      salesperson: f.salesperson,
      status: f.status,
      statusOther: f.status === "OTHER" ? f.statusOther : null,
      ...f.transport,
      remarks: f.remarks,
      lines: active.map((l) => ({ id: l.id, colourId: l.colourId, size: l.size, thickness: l.thickness, finish: l.finish, quantity: Number(l.quantity), remarks: l.remarks })),
      knownLineIds: request.items.map((i) => i.id),
    }).finally(() => {
      busyRef.current = false;
    });
    setBusy(false);
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {});
      return toast.error(res.error);
    }
    toast.success(res.message ?? "Saved");
    onClose();
  };

  return (
    <>
      <Modal
        open
        // While "discard changes?" is open, Escape and outside clicks belong to it.
        onClose={confirmDiscard ? () => {} : requestClose}
        size="2xl"
        title={`Edit ${request.requestNo}`}
        description="Change any detail, then Save changes. Nothing is saved until you do, and stock is not moved by an edit."
        footer={
          <>
            {onDelete && (
              <button type="button" className="btn-ghost mr-auto text-red-600 hover:bg-red-50" onClick={onDelete} disabled={busy}>
                <Trash2 className="h-4 w-4" /> Delete request
              </button>
            )}
            {dirty && <span className={cn("text-xs text-amber-700", !onDelete && "mr-auto")}>Unsaved changes</span>}
            <button type="button" className="btn-secondary" onClick={requestClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={save} disabled={busy || !dirty || !options}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <Section title="Request details">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Request date" required error={errors.requestDate}>
                <input type="date" className="input" value={f.requestDate} aria-invalid={!!errors.requestDate} onChange={(e) => set({ requestDate: e.target.value })} />
              </Field>
              <Field label="Customer Name" required error={errors.customerName}>
                <input className="input" value={f.customerName} aria-invalid={!!errors.customerName} onChange={(e) => set({ customerName: e.target.value })} />
              </Field>
              <Field label="Requested By" required error={errors.salesperson}>
                <input className="input" value={f.salesperson} aria-invalid={!!errors.salesperson} onChange={(e) => set({ salesperson: e.target.value })} />
              </Field>
            </div>
          </Section>

          <Section title="Status, transport & remarks">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Live Status" error={errors.status}>
                <select className="input" value={f.status ?? ""} onChange={(e) => set({ status: (e.target.value || null) as RequestStatusName | null })}>
                  <option value="">Not set</option>
                  {REQUEST_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {REQUEST_STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </Field>
              {f.status === "OTHER" && (
                <Field label="Custom status" required error={errors.statusOther}>
                  <input className="input" value={f.statusOther} aria-invalid={!!errors.statusOther} placeholder="e.g. On hold" onChange={(e) => set({ statusOther: e.target.value })} />
                </Field>
              )}
            </div>
            {f.status === "DISPATCHED" && request.items.some((i) => i.requested > i.issued) && (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Setting the status doesn&apos;t deduct stock. To issue pieces from stock, record a dispatch on the request page.
              </p>
            )}
            <div className="mt-4">
              <TransportFields value={f.transport} onChange={(t) => set({ transport: t })} errors={errors} />
            </div>
            <Field label="Remarks" error={errors.remarks} className="mt-4">
              <textarea className="input min-h-[72px]" value={f.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="Observations, sample details, follow-ups…" />
            </Field>
          </Section>

          <Section
            title={`Colour lines (${active.length})`}
            aside={
              <span className="text-xs text-gray-500">
                {totalPcs.toLocaleString("en-IN")} pcs requested{removedCount > 0 && <span className="text-red-600"> · {removedCount} to remove</span>}
              </span>
            }
          >
            {!options ? (
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-4 py-6 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading colours and specifications…
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="table-grid min-w-full text-sm">
                    <thead>
                      <tr>
                        <th className="th w-12 text-center">No.</th>
                        <th className="th min-w-[15rem]">Colour</th>
                        <th className="th min-w-[7rem]">Size</th>
                        <th className="th min-w-[7rem]">Thickness</th>
                        <th className="th min-w-[7rem]">Finish</th>
                        <th className="th w-24 text-right">Qty</th>
                        <th className="th w-16 text-right">Issued</th>
                        <th className="th min-w-[10rem]">Line remarks</th>
                        <th className="th w-12" aria-label="Remove" />
                      </tr>
                    </thead>
                    <tbody>
                      {f.lines.map((l) => {
                        const n = lineIndex.get(l.key);
                        const locked = l.issued > 0;
                        if (l.removed) {
                          const colour = options.colours.find((c) => c.id === l.colourId);
                          return (
                            <tr key={l.key} className="bg-red-50/40">
                              <td className="td text-center text-xs text-gray-400">—</td>
                              <td className="td text-gray-400 line-through" colSpan={6}>
                                {colour?.name ?? "Colour"} · {l.size} · {l.thickness} · {l.finish} · {l.quantity} pcs
                              </td>
                              <td className="td text-xs text-red-600">Removed when you save</td>
                              <td className="td text-center">
                                <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800" title="Keep this line" onClick={() => setLine(l.key, { removed: false })}>
                                  <Undo2 className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        }
                        return (
                          <tr key={l.key} className={cn(!l.id && "bg-emerald-50/30")}>
                            <td className="td text-center text-xs font-semibold tabular-nums text-gray-500">{(n ?? 0) + 1}</td>
                            <td className="td">
                              {locked ? (
                                <LockedValue issued={l.issued}>{labelOf(options.colours, l.colourId)}</LockedValue>
                              ) : (
                                <ColourPicker colours={options.colours} value={l.colourId} invalid={!!lineError(l.key, "colourId")} onChange={(id) => setLine(l.key, { colourId: id })} />
                              )}
                              <CellError msg={lineError(l.key, "colourId")} />
                            </td>
                            {(["size", "thickness", "finish"] as const).map((k) => (
                              <td key={k} className="td">
                                {locked ? (
                                  <LockedValue issued={l.issued}>{l[k]}</LockedValue>
                                ) : (
                                  <SpecSelect
                                    options={k === "size" ? options.specs.sizes : k === "thickness" ? options.specs.thicknesses : options.specs.finishes}
                                    value={l[k]}
                                    invalid={!!lineError(l.key, k)}
                                    placeholder={k === "size" ? "Size" : k === "thickness" ? "Thickness" : "Finish"}
                                    onChange={(v) => setLine(l.key, { [k]: v })}
                                  />
                                )}
                                <CellError msg={lineError(l.key, k)} />
                              </td>
                            ))}
                            <td className="td">
                              <input
                                type="number"
                                min={Math.max(1, l.issued)}
                                className="input input-sm text-right tabular-nums"
                                value={l.quantity}
                                aria-invalid={!!lineError(l.key, "quantity")}
                                onChange={(e) => setLine(l.key, { quantity: e.target.value })}
                              />
                              <CellError msg={lineError(l.key, "quantity")} />
                            </td>
                            <td className="td num text-gray-500">{l.issued || "—"}</td>
                            <td className="td">
                              <input className="input input-sm" value={l.remarks} placeholder="Optional" onChange={(e) => setLine(l.key, { remarks: e.target.value })} />
                            </td>
                            <td className="td text-center">
                              <button
                                type="button"
                                className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
                                title={locked ? `${pcs(l.issued)} issued: this line can't be removed` : "Remove line"}
                                disabled={locked}
                                onClick={() => removeLine(l)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {errors.lines && <p className="field-error">{errors.lines}</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <button type="button" className="btn-secondary btn-sm" onClick={addLine}>
                    <Plus className="h-3.5 w-3.5" /> Add colour line
                  </button>
                  {request.items.some((i) => i.issued > 0) && (
                    <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                      <Lock className="h-3 w-3" /> Lines with issued pieces keep their colour and specification, and can&apos;t go below the issued quantity.
                    </span>
                  )}
                </div>
              </>
            )}
          </Section>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={onClose}
        title="Discard your changes?"
        confirmLabel="Discard changes"
        danger
        message={`The changes to ${request.requestNo} haven't been saved. Close without saving them?`}
      />
    </>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-gray-100 pb-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function LockedValue({ issued, children }: { issued: number; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-gray-700" title={`${pcs(issued)} issued: locked`}>
      <Lock className="h-3 w-3 shrink-0 text-gray-400" />
      {children}
    </span>
  );
}

function CellError({ msg }: { msg?: string }) {
  return msg ? <p className="mt-0.5 text-[11px] leading-tight text-red-600">{msg}</p> : null;
}

function labelOf(colours: PickerColour[], id: string) {
  const c = colours.find((x) => x.id === id);
  return c ? `${c.name} · ${c.seriesName}${c.code ? ` · ${c.code}` : ""}` : "—";
}

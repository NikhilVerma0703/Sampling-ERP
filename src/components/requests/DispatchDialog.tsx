"use client";

// Records that samples were physically issued, and deducts them from stock.
// Each line defaults to what can be issued right now (min of outstanding and
// stock); the In-charge can lower it. A fresh idempotency key is created each
// time the dialog opens, so a double-click or retry never deducts twice.

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PackageCheck } from "lucide-react";
import { dispatchAction } from "@/app/actions/requests";
import { AvailabilityBadge, Field } from "@/components/ui/basics";
import { Modal } from "@/components/ui/Modal";
import { todayIso } from "@/lib/domain/dates";
import type { RequestItemView } from "@/lib/server/requests";
import { cn, newIdempotencyKey } from "@/lib/utils";
import { TransportFields, type TransportValue } from "./TransportFields";

export function DispatchDialog({
  open,
  onClose,
  requestId,
  requestNo,
  items,
  transport,
}: {
  open: boolean;
  onClose: () => void;
  requestId: string;
  requestNo: string;
  items: RequestItemView[];
  transport: TransportValue;
}) {
  const open_ = items.filter((i) => i.availability.outstanding > 0);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [tv, setTv] = useState<TransportValue>(transport);
  const [remarks, setRemarks] = useState("");
  const [markDispatched, setMarkDispatched] = useState(true);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  // Clicks that land before React re-renders the button as disabled are ignored (the idempotency key keeps stock safe either way).
  const busyRef = useRef(false);
  const [step, setStep] = useState<"edit" | "confirm">("edit");

  useEffect(() => {
    if (!open) return;
    setQty(Object.fromEntries(open_.map((i) => [i.id, String(i.availability.issuable)])));
    setDate(todayIso());
    setTv(transport);
    setRemarks("");
    setKey(newIdempotencyKey());
    setStep("edit");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const lines = useMemo(
    () =>
      open_.map((i) => {
        const raw = qty[i.id] ?? "";
        const n = raw === "" ? 0 : Number(raw);
        const error = !Number.isInteger(n) || n < 0 ? "Whole number" : n > i.availability.outstanding ? `Max ${i.availability.outstanding} to issue` : n > i.availability.available ? `Only ${i.availability.available} in stock` : null;
        return { item: i, n, error };
      }),
    [open_, qty],
  );
  const toIssue = lines.filter((l) => l.n > 0);
  const hasError = lines.some((l) => l.error);
  const pieces = toIssue.reduce((s, l) => s + l.n, 0);
  const willComplete = open_.every((i) => (lines.find((l) => l.item.id === i.id)?.n ?? 0) >= i.availability.outstanding);

  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const res = await dispatchAction({
      requestId,
      idempotencyKey: key,
      dispatchDate: date,
      ...tv,
      remarks,
      markDispatched,
      lines: toIssue.map((l) => ({ requestItemId: l.item.id, quantity: l.n })),
    }).finally(() => {
      busyRef.current = false;
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error, { duration: 10000 });
      setStep("edit");
      return;
    }
    toast.success(res.message);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      size="xl"
      title={`Record dispatch — ${requestNo}`}
      description="Enter what was actually issued. Stock is deducted when you confirm."
      footer={
        step === "edit" ? (
          <>
            <span className="mr-auto text-sm text-gray-600">
              {toIssue.length} line(s), <b>{pieces.toLocaleString("en-IN")}</b> pcs to deduct
            </span>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={hasError || toIssue.length === 0} onClick={() => setStep("confirm")}>
              Review
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn-secondary" onClick={() => setStep("edit")} disabled={busy}>
              Back
            </button>
            <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
              <PackageCheck className="h-4 w-4" /> {busy ? "Deducting…" : `Confirm — deduct ${pieces.toLocaleString("en-IN")} pcs`}
            </button>
          </>
        )
      }
    >
      {step === "edit" ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="min-w-full divide-y divide-gray-100 text-sm">
              <thead>
                <tr>
                  <th className="th">Colour</th>
                  <th className="th">Specification</th>
                  <th className="th text-right">To issue</th>
                  <th className="th text-right">In stock</th>
                  <th className="th">Availability</th>
                  <th className="th w-32 text-right">Issue now</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map(({ item: i, error }) => (
                  <tr key={i.id}>
                    <td className="td">
                      <div className="font-medium">{i.colourName}</div>
                      <div className="text-xs text-gray-500">
                        {i.seriesName}
                        {i.colourCode ? ` · ${i.colourCode}` : ""}
                      </div>
                    </td>
                    <td className="td text-xs">
                      {i.size} · {i.thickness} · {i.finish}
                    </td>
                    <td className="td num">{i.availability.outstanding}</td>
                    <td className="td num">{i.availability.available}</td>
                    <td className="td">
                      <AvailabilityBadge state={i.availability.state} />
                    </td>
                    <td className="td">
                      <input
                        type="number"
                        min={0}
                        max={Math.min(i.availability.outstanding, i.availability.available)}
                        className={cn("input input-sm text-right", error && "border-red-400")}
                        value={qty[i.id] ?? ""}
                        onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value }))}
                      />
                      {error && <div className="mt-0.5 text-right text-[11px] text-red-600">{error}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Dispatch date" required>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Remarks" className="md:col-span-2">
              <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" />
            </Field>
          </div>
          <TransportFields value={tv} onChange={setTv} />
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={markDispatched} onChange={(e) => setMarkDispatched(e.target.checked)} />
            Set Live Status to <b>Dispatched</b> when every line is fully issued
          </label>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            You are confirming that these samples were <b>actually issued</b> on {date}. The quantities below will be deducted from stock and recorded in the ledger against {requestNo}.
          </p>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
            {toIssue.map((l) => (
              <li key={l.item.id} className="flex justify-between px-3 py-2">
                <span>
                  {l.item.colourName} <span className="text-gray-500">· {l.item.size} · {l.item.thickness} · {l.item.finish}</span>
                </span>
                <span className="font-semibold tabular-nums">−{l.n}</span>
              </li>
            ))}
          </ul>
          {!willComplete && <p className="text-amber-700">Some lines stay partly open — they can be issued later with another dispatch.</p>}
        </div>
      )}
    </Modal>
  );
}

"use client";

// Confirms permanently deleting a colour. It first loads what the colour takes
// with it (stock lines, ledger rows, request lines, dispatches…), shows the
// numbers, and only then enables "Permanently Delete". When anything else is
// affected, the In-charge must also tick that they understand. The server
// counts again under lock and refuses if the numbers changed in between.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { colourDeleteImpactAction, deleteColourAction } from "@/app/actions/colours";
import { Modal } from "@/components/ui/Modal";
import type { ColourDeleteImpact } from "@/lib/server/colours";

type Impact = ColourDeleteImpact & { key: string };

const n = (v: number) => v.toLocaleString("en-IN");
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;

export function DeleteColourDialog({
  colour,
  onClose,
  onDeleted,
}: {
  colour: { id: string; name: string; code: string | null; seriesName: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [impact, setImpact] = useState<Impact | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    setImpact(null);
    setLoadError(null);
    setUnderstood(false);
    const res = await colourDeleteImpactAction(colour.id);
    if (res.ok) setImpact(res.data);
    else setLoadError(res.error);
  }, [colour.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const linked = !!impact && (impact.stock.combinations > 0 || impact.requests.lines > 0);
  const canDelete = !!impact && !busy && (!linked || understood);

  const confirm = async () => {
    if (!impact || !canDelete || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const res = await deleteColourAction(colour.id, impact.key).finally(() => {
      busyRef.current = false;
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      void load(); // show the latest numbers before another try
      return;
    }
    toast.success(res.message ?? "Colour deleted");
    onClose();
    onDeleted();
  };

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="md"
      title="Permanently delete this colour?"
      description={`${colour.name} · ${colour.seriesName}${colour.code ? ` · Code ${colour.code}` : ""}`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={confirm}
            disabled={!canDelete}
            title={!impact ? "Loading what this colour is used in…" : linked && !understood ? "Tick the box above to confirm" : undefined}
          >
            {busy ? "Deleting…" : "Permanently Delete"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-gray-700">
        <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Are you sure you want to permanently delete this colour? This action may affect the Colour Master, Request Form dropdowns, Inventory, Stock
            Balance, and Request Management records associated with this colour. <b>This action cannot be undone.</b>
          </p>
        </div>

        {loadError ? (
          <div className="space-y-2">
            <p className="text-red-700">{loadError}</p>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : !impact ? (
          <p className="flex items-center gap-2 text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking where this colour is used…
          </p>
        ) : !linked ? (
          <p className="text-gray-600">
            No stock and no request uses this colour, so only the colour itself is removed from the Colour Master and the dropdowns.
            {impact.seriesRemoved && <> It is the last colour in series {impact.colour.seriesName}, so that series is removed too.</>}
          </p>
        ) : (
          <>
            <div>
              <p className="mb-2 font-medium text-gray-900">These records will be permanently deleted with it:</p>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                <ImpactRow label="Inventory (Stock Balance)">
                  {plural(impact.stock.combinations, "stock line")} ({plural(impact.stock.pieces, "pc")} on hand)
                </ImpactRow>
                <ImpactRow label="Stock ledger">
                  {plural(impact.stock.ledgerRows, "movement")}
                  {impact.stock.entriesRemoved > 0 && <>, and {plural(impact.stock.entriesRemoved, "stock entry", "stock entries")} that only contain this colour</>}
                </ImpactRow>
                <ImpactRow label="Historical requests">
                  {impact.requests.lines === 0 ? (
                    "None"
                  ) : (
                    <>
                      {plural(impact.requests.lines, "request line")} in {plural(impact.requests.requests, "request")}
                      {impact.requests.issuedPieces > 0 && <> ({plural(impact.requests.issuedPieces, "pc")} already issued)</>}
                    </>
                  )}
                </ImpactRow>
                {impact.requests.removed > 0 && (
                  <ImpactRow label="Requests deleted entirely" danger>
                    {plural(impact.requests.removed, "request")} {impact.requests.removed === 1 ? "contains" : "contain"} only this colour:{" "}
                    {impact.requests.removedNos.slice(0, 8).join(", ")}
                    {impact.requests.removedNos.length > 8 && ` and ${n(impact.requests.removedNos.length - 8)} more`}
                  </ImpactRow>
                )}
                {impact.requests.dispatchLines > 0 && (
                  <ImpactRow label="Dispatches">
                    {plural(impact.requests.dispatchLines, "dispatch line")}
                    {impact.requests.dispatchesRemoved > 0 && <>, {plural(impact.requests.dispatchesRemoved, "dispatch", "dispatches")} deleted entirely</>}
                  </ImpactRow>
                )}
                {impact.seriesRemoved && <ImpactRow label="Series">{impact.colour.seriesName} has no other colour, so it is removed too</ImpactRow>}
              </ul>
              {impact.requests.lines > impact.requests.removed && impact.requests.requests > impact.requests.removed && (
                <p className="mt-2 text-xs text-gray-500">The other requests keep their other colour lines; each one&apos;s history notes the removed line.</p>
              )}
            </div>
            <p className="text-xs text-gray-500">
              To stop using this colour but keep its stock and request history, Cancel and set its Status to Discontinued instead.
            </p>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-gray-200 px-3 py-2 hover:bg-gray-50">
              <input type="checkbox" className="mt-0.5" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} disabled={busy} />
              <span>I understand that this colour and all the records listed above will be permanently deleted.</span>
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}

function ImpactRow({ label, children, danger }: { label: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <li className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
      <span className="w-48 shrink-0 text-xs font-medium uppercase tracking-wide text-gray-500">{label}</span>
      <span className={danger ? "font-medium text-red-700" : "text-gray-800"}>{children}</span>
    </li>
  );
}

"use client";

// Confirms deleting a request with all its colour lines. When samples were
// already issued from stock, the In-charge must say what happens to that stock
// (they know whether the samples actually left), so nothing is guessed.

import { useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, PackageCheck, Undo2 } from "lucide-react";
import { deleteRequestAction } from "@/app/actions/requests";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

export type DeletableRequest = { id: string; requestNo: string; customerName: string; lines: number; requested: number; issued: number };

export function DeleteRequestDialog({ request: r, onClose, onDeleted }: { request: DeletableRequest; onClose: () => void; onDeleted?: () => void }) {
  const [stock, setStock] = useState<"KEEP" | "RETURN" | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const issued = r.issued > 0;
  const pcs = (n: number) => `${n.toLocaleString("en-IN")} pc${n === 1 ? "" : "s"}`;

  const confirm = async () => {
    if ((issued && !stock) || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const res = await deleteRequestAction(r.id, issued ? stock! : undefined).finally(() => {
      busyRef.current = false;
    });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message ?? "Request deleted");
    onClose();
    onDeleted?.();
  };

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="md"
      title={`Delete ${r.requestNo}?`}
      description={r.customerName}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={confirm} disabled={busy || (issued && !stock)} title={issued && !stock ? "Choose what happens to the issued stock first" : undefined}>
            {busy ? "Deleting…" : "Delete request"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-gray-700">
        <p>
          This permanently deletes the request and its {r.lines} colour line{r.lines === 1 ? "" : "s"} ({pcs(r.requested)} requested). It can&apos;t be undone.
        </p>
        {issued ? (
          <div className="space-y-2">
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <b>{pcs(r.issued)}</b> were already issued from stock for this request. Its dispatches are deleted with it. What should happen to that stock?
              </span>
            </div>
            <Choice
              checked={stock === "KEEP"}
              onSelect={() => setStock("KEEP")}
              icon={<PackageCheck className="h-4 w-4" />}
              title="The samples were sent: keep stock as it is"
              detail="Stock stays deducted. The stock ledger keeps its entries, noted as from a deleted request."
            />
            <Choice
              checked={stock === "RETURN"}
              onSelect={() => setStock("RETURN")}
              icon={<Undo2 className="h-4 w-4" />}
              title={`The dispatch was a mistake: put ${pcs(r.issued)} back into stock`}
              detail="Each piece is added back to its stock line, with a matching entry in the stock ledger."
            />
          </div>
        ) : (
          <p className="text-gray-500">No samples were issued for this request, so stock is not affected.</p>
        )}
      </div>
    </Modal>
  );
}

function Choice({ checked, onSelect, icon, title, detail }: { checked: boolean; onSelect: () => void; icon: React.ReactNode; title: string; detail: string }) {
  return (
    <label className={cn("flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 transition", checked ? "border-brand bg-brand-50" : "border-gray-200 hover:bg-gray-50")}>
      <input type="radio" name="delete-stock" className="mt-1" checked={checked} onChange={onSelect} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium text-gray-900">
          <span className="text-gray-500">{icon}</span>
          {title}
        </span>
        <span className="mt-0.5 block text-xs text-gray-500">{detail}</span>
      </span>
    </label>
  );
}

"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { FileUp } from "lucide-react";
import { applyMasterAction, previewMasterAction } from "@/app/actions/colours";
import { Badge } from "@/components/ui/basics";
import { Modal } from "@/components/ui/Modal";
import type { MasterPlanRow } from "@/lib/server/colours";
import { cn } from "@/lib/utils";

const ACTION_TONE = { CREATE: "green", UPDATE: "blue", UNCHANGED: "gray", CONFLICT: "red" } as const;
const ACTION_LABEL = { CREATE: "New", UPDATE: "Update", UNCHANGED: "Already in ERP", CONFLICT: "Conflict" } as const;

/**
 * Colour master import: choose file → preview every row (new / update /
 * unchanged / conflict, with warnings) → tick what to import → apply.
 * Rows with warnings and conflicts start unticked.
 */
export function MasterImport() {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<MasterPlanRow[] | null>(null);
  const [hash, setHash] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | "actionable" | "warnings">("actionable");

  const reset = () => {
    setFile(null);
    setPlan(null);
    setSelected(new Set());
    setNotes([]);
  };

  const preview = async (f: File) => {
    setFile(f);
    setBusy(true);
    const fd = new FormData();
    fd.set("file", f);
    const res = await previewMasterAction(fd);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setPlan(res.data.plan);
    setHash(res.data.hash);
    setNotes(res.data.notes);
    setSelected(new Set(res.data.plan.filter((p) => p.defaultSelected).map((p) => p.id)));
  };

  const apply = async () => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("hash", hash);
    fd.set("selected", JSON.stringify(Array.from(selected)));
    const res = await applyMasterAction(fd);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message);
    setOpen(false);
    reset();
  };

  const counts = useMemo(() => {
    const c = { CREATE: 0, UPDATE: 0, UNCHANGED: 0, CONFLICT: 0, warnings: 0 };
    plan?.forEach((p) => {
      c[p.action]++;
      if (p.warnings.length) c.warnings++;
    });
    return c;
  }, [plan]);

  const shown = (plan ?? []).filter((p) =>
    filter === "all" ? true : filter === "warnings" ? p.warnings.length > 0 || p.action === "CONFLICT" : p.action === "CREATE" || p.action === "UPDATE" || p.action === "CONFLICT",
  );
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        <FileUp className="h-4 w-4" /> Import colour master
      </button>
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        size="xl"
        title="Import colour master (Excel)"
        description="Reads Series → Colour Code → Colour Name. Nothing is saved until you click Import."
        footer={
          plan && (
            <>
              <span className="mr-auto text-sm text-gray-500">{selected.size} row(s) ticked</span>
              <button type="button" className="btn-secondary" onClick={reset} disabled={busy}>
                Choose another file
              </button>
              <button type="button" className="btn-primary" onClick={apply} disabled={busy || selected.size === 0}>
                {busy ? "Importing…" : `Import ${selected.size} row(s)`}
              </button>
            </>
          )
        }
      >
        {!plan ? (
          <label className={cn("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 px-6 py-12 text-center hover:border-brand-400 hover:bg-brand-50/30", busy && "opacity-60")}>
            <FileUp className="mb-2 h-8 w-8 text-gray-400" />
            <span className="text-sm font-medium text-gray-800">{busy ? "Reading…" : "Choose the colour master .xlsx"}</span>
            <span className="mt-1 text-xs text-gray-500">The PACIFIC colour-code layout, or a sheet with Series / Colour Code / Colour Name columns.</span>
            <input type="file" accept=".xlsx" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && preview(e.target.files[0])} />
          </label>
        ) : (
          <div className="space-y-3">
            <ul className="list-disc pl-5 text-xs text-gray-500">
              {notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone="green">{counts.CREATE} new</Badge>
              <Badge tone="blue">{counts.UPDATE} updates</Badge>
              <Badge tone="gray">{counts.UNCHANGED} already in ERP</Badge>
              <Badge tone="red">{counts.CONFLICT} conflicts</Badge>
              <Badge tone="amber">{counts.warnings} with warnings</Badge>
              <select className="input ml-auto w-auto py-1 text-xs" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                <option value="actionable">New, updates & conflicts</option>
                <option value="warnings">Warnings & conflicts only</option>
                <option value="all">All rows</option>
              </select>
            </div>
            <div className="max-h-[50vh] overflow-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0">
                  <tr>
                    <th className="th w-8">
                      <input
                        type="checkbox"
                        checked={shown.length > 0 && shown.every((p) => selected.has(p.id) || p.action === "UNCHANGED" || p.action === "CONFLICT")}
                        onChange={(e) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            shown.forEach((p) => {
                              if (p.action === "UNCHANGED" || p.action === "CONFLICT") return;
                              if (e.target.checked) n.add(p.id);
                              else n.delete(p.id);
                            });
                            return n;
                          })
                        }
                      />
                    </th>
                    <th className="th">Series</th>
                    <th className="th">Code</th>
                    <th className="th">Colour Name</th>
                    <th className="th">Status</th>
                    <th className="th">Action</th>
                    <th className="th">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {shown.map((p) => (
                    <tr key={p.id} className={cn(p.warnings.length > 0 && "bg-amber-50/40", p.action === "CONFLICT" && "bg-red-50/40")}>
                      <td className="td">
                        <input
                          type="checkbox"
                          checked={selected.has(p.id)}
                          disabled={p.action === "UNCHANGED" || p.action === "CONFLICT"}
                          onChange={() => toggle(p.id)}
                        />
                      </td>
                      <td className="td">{p.series}</td>
                      <td className="td font-mono text-xs">{p.code ?? "—"}</td>
                      <td className="td font-medium">{p.name}</td>
                      <td className="td text-xs">{p.status === "DISCONTINUED" ? <Badge tone="amber">Discontinued</Badge> : p.status === "ACTIVE" ? "Active" : "—"}</td>
                      <td className="td">
                        <Badge tone={ACTION_TONE[p.action]}>{ACTION_LABEL[p.action]}</Badge>
                      </td>
                      <td className="td text-xs text-gray-600">
                        {[...p.changes, ...p.warnings].map((w) => (
                          <div key={w}>{w}</div>
                        ))}
                        <div className="text-gray-400">
                          {p.sheet} row {p.row}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

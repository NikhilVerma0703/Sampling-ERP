"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileUp } from "lucide-react";
import { confirmStockUploadAction, previewStockUploadAction } from "@/app/actions/inventory";
import { ColourPicker } from "@/components/colours/ColourPicker";
import type { PickerColour } from "@/components/colours/colour-search";
import { Badge, Card, Field } from "@/components/ui/basics";
import type { StockRowResult } from "@/lib/domain/stock-rows";
import { cn } from "@/lib/utils";

/** Bulk opening stock / additions from Excel: upload → preview → fix colours → confirm. */
export function StockUpload({ colours, today }: { colours: PickerColour[]; today: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<StockRowResult[] | null>(null);
  const [hash, setHash] = useState("");
  const [dup, setDup] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState({ kind: "OPENING" as "OPENING" | "RECEIPT", entryDate: today, reference: "", remarks: "" });

  const preview = async (f: File) => {
    setFile(f);
    setBusy(true);
    const fd = new FormData();
    fd.set("file", f);
    const res = await previewStockUploadAction(fd);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setRows(res.data.rows);
    setHash(res.data.hash);
    setDup(res.data.alreadyImported);
    setPicks({});
  };

  // Rows whose only problem is an unrecognised colour can be fixed by picking it.
  const effective = (rows ?? []).map((r) => {
    const picked = picks[String(r.rowNumber)];
    if (!picked) return r;
    const errors = r.errors.filter((e) => e.field !== "colour");
    return { ...r, errors };
  });
  const bad = effective.filter((r) => r.errors.length > 0);
  const total = effective.reduce((s, r) => s + (Number(r.input.quantity) || 0), 0);

  const confirm = async () => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("payload", JSON.stringify({ ...meta, hash, colourPicks: picks }));
    const res = await confirmStockUploadAction(fd);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message);
    setRows(null);
    setFile(null);
  };

  return (
    <div className="space-y-4">
      <Card
        title="Upload stock from Excel"
        actions={
          <a href="/api/templates/stock" className="btn-secondary btn-sm">
            <FileSpreadsheet className="h-3.5 w-3.5" /> Download stock template
          </a>
        }
      >
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Type">
            <select className="input" value={meta.kind} onChange={(e) => setMeta({ ...meta, kind: e.target.value as "OPENING" | "RECEIPT" })}>
              <option value="OPENING">Opening stock</option>
              <option value="RECEIPT">Stock addition</option>
            </select>
          </Field>
          <Field label="Entry date">
            <input type="date" className="input" value={meta.entryDate} onChange={(e) => setMeta({ ...meta, entryDate: e.target.value })} />
          </Field>
          <Field label="Reference">
            <input className="input" value={meta.reference} onChange={(e) => setMeta({ ...meta, reference: e.target.value })} />
          </Field>
          <Field label="Remarks">
            <input className="input" value={meta.remarks} onChange={(e) => setMeta({ ...meta, remarks: e.target.value })} />
          </Field>
        </div>
        <label className={cn("mt-4 flex cursor-pointer items-center justify-center gap-3 rounded-lg border-2 border-dashed border-gray-300 px-4 py-6 text-sm hover:border-brand-400 hover:bg-brand-50/30", busy && "opacity-60")}>
          <FileUp className="h-5 w-5 text-gray-400" />
          <span>{busy ? "Reading…" : file ? `${file.name} — choose another file` : "Choose a filled stock template (.xlsx)"}</span>
          <input type="file" accept=".xlsx" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && preview(e.target.files[0])} />
        </label>
      </Card>

      {rows && (
        <Card
          title={`Preview — ${rows.length} row(s), ${total.toLocaleString("en-IN")} pcs`}
          actions={
            bad.length === 0 ? <Badge tone="green"><CheckCircle2 className="h-3 w-3" /> All rows valid</Badge> : <Badge tone="red"><AlertTriangle className="h-3 w-3" /> {bad.length} row(s) need correction</Badge>
          }
          bodyClassName="p-0"
        >
          {dup && <div className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">This exact file was already imported as {dup}. It can&apos;t be imported again.</div>}
          <div className="max-h-[55vh] overflow-auto">
            <table className="min-w-full">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="th">Row</th>
                  <th className="th">Series Name</th>
                  <th className="th min-w-[16rem]">Colour Name</th>
                  <th className="th">Size</th>
                  <th className="th">Thickness</th>
                  <th className="th">Finish</th>
                  <th className="th text-right">Qty</th>
                  <th className="th">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {effective.map((r) => {
                  const colourErr = rows.find((x) => x.rowNumber === r.rowNumber)!.errors.find((e) => e.field === "colour");
                  const picked = colours.find((c) => c.id === picks[String(r.rowNumber)]);
                  return (
                    <tr key={r.rowNumber} className={cn(r.errors.length > 0 && "bg-red-50/50")}>
                      <td className="td text-xs text-gray-500">{r.rowNumber}</td>
                      <td className="td text-sm">{picked?.seriesName ?? r.values?.colour.seriesName ?? r.input.seriesText ?? "—"}</td>
                      <td className="td">
                        {colourErr ? (
                          <div className="space-y-1">
                            <div className="text-xs text-red-600">{colourErr.message} — pick the colour:</div>
                            <ColourPicker
                              colours={colours}
                              value={picks[String(r.rowNumber)]}
                              suggestions={r.suggestions as PickerColour[]}
                              onChange={(id) => setPicks((p) => ({ ...p, [String(r.rowNumber)]: id }))}
                            />
                          </div>
                        ) : (
                          <span className="text-sm">{r.values ? `${r.values.colour.name}${r.values.colour.code ? ` · ${r.values.colour.code}` : ""}` : r.input.colourText}</span>
                        )}
                      </td>
                      <td className="td">{r.values?.size.value ?? r.input.size}</td>
                      <td className="td">{r.values?.thickness.value ?? r.input.thickness}</td>
                      <td className="td">{r.values?.finish.value ?? r.input.finish}</td>
                      <td className="td num">{r.input.quantity}</td>
                      <td className="td text-xs">
                        {r.errors.filter((e) => e.field !== "colour").map((e) => (
                          <div key={e.message} className="text-red-600">{e.message}</div>
                        ))}
                        {r.warnings.map((w) => (
                          <div key={w.message} className="text-amber-700">{w.message}</div>
                        ))}
                        {r.errors.length === 0 && r.warnings.length === 0 && <span className="text-emerald-600">OK</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-4 py-3">
            <span className="mr-auto text-xs text-gray-500">All rows are posted together, or none are.</span>
            <button type="button" className="btn-primary" disabled={busy || bad.length > 0 || !!dup} onClick={confirm}>
              {busy ? "Saving…" : `Post ${rows.length} line(s) to stock`}
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}

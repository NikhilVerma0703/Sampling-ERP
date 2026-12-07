"use client";

import { useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Plus, Save, X } from "lucide-react";
import { createStockEntryAction } from "@/app/actions/inventory";
import { AddColourDialog } from "@/components/colours/AddColourDialog";
import { ColourPicker } from "@/components/colours/ColourPicker";
import type { PickerColour } from "@/components/colours/colour-search";
import { stockKey, type SpecLists } from "@/components/requests/RequestForm";
import { SpecSelect } from "@/components/requests/SpecSelect";
import { Card, Field } from "@/components/ui/basics";
import { ConfirmDialog } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";
import { stockEntrySchema, type StockEntryFormInput } from "@/lib/validation/schemas";

type FormColour = PickerColour & { seriesId: string };

const blankLine = () => ({ seriesId: "", colourId: "", size: "", thickness: "", finish: "", quantity: "" as unknown as number, direction: "IN" as const, remarks: "" });

export function StockEntryForm({
  colours: initial,
  series,
  specs,
  stock,
  today,
}: {
  colours: FormColour[];
  series: { id: string; name: string }[];
  specs: SpecLists;
  stock: Record<string, number>;
  today: string;
}) {
  const [colours, setColours] = useState(initial);
  const [addFor, setAddFor] = useState<{ index: number; name: string; seriesId?: string } | null>(null);
  const [confirming, setConfirming] = useState<StockEntryFormInput | null>(null);
  // The save runs from the confirm dialog (not the form submit), so it needs its own busy flag:
  // a second click while the first save is on its way must not post the entry twice.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const form = useForm<StockEntryFormInput>({
    resolver: zodResolver(stockEntrySchema),
    defaultValues: { kind: "RECEIPT", entryDate: today, reference: "", remarks: "", lines: [blankLine()] },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "lines", keyName: "key" });
  const kind = useWatch({ control: form.control, name: "kind" });
  const lines = useWatch({ control: form.control, name: "lines" }) ?? [];
  const e = form.formState.errors;

  const save = async (values: StockEntryFormInput) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const res = await createStockEntryAction(values).finally(() => {
      savingRef.current = false;
      setSaving(false);
    });
    setConfirming(null);
    if (!res.ok) {
      toast.error(res.error);
      for (const [k, m] of Object.entries(res.fieldErrors ?? {})) form.setError(k as never, { message: m });
      return;
    }
    toast.success(res.message);
    form.reset({ kind: values.kind, entryDate: values.entryDate, reference: "", remarks: "", lines: [blankLine()] });
  };

  // Series first: choosing one narrows the colours; choosing a colour fills in its series.
  const pickSeries = (i: number, seriesId: string) => {
    form.setValue(`lines.${i}.seriesId`, seriesId);
    const picked = colours.find((c) => c.id === lines[i]?.colourId);
    if (picked && seriesId && picked.seriesId !== seriesId) form.setValue(`lines.${i}.colourId`, "", { shouldValidate: form.formState.isSubmitted });
  };
  const pickColour = (i: number, colourId: string) => {
    const picked = colours.find((c) => c.id === colourId);
    if (picked) form.setValue(`lines.${i}.seriesId`, picked.seriesId);
    form.setValue(`lines.${i}.colourId`, colourId, { shouldValidate: true });
  };

  const totalIn = lines.filter((l) => l.direction !== "OUT").reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const totalOut = lines.filter((l) => l.direction === "OUT").reduce((s, l) => s + (Number(l.quantity) || 0), 0);

  return (
    <form onSubmit={form.handleSubmit((v) => setConfirming(v))} className="space-y-4">
      <Card title="Entry details">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Type" required>
            <select className="input" {...form.register("kind")}>
              <option value="RECEIPT">Stock addition (new samples received)</option>
              <option value="OPENING">Opening stock</option>
              <option value="ADJUSTMENT">Adjustment (correction, damage, count difference)</option>
            </select>
          </Field>
          <Field label="Entry date" required error={e.entryDate?.message}>
            <input type="date" className="input" {...form.register("entryDate")} />
          </Field>
          <Field label="Reference" hint="e.g. production batch, challan no." error={e.reference?.message}>
            <input className="input" {...form.register("reference")} />
          </Field>
          <Field label={kind === "ADJUSTMENT" ? "Reason (required)" : "Remarks"} error={e.remarks?.message}>
            <input className="input" {...form.register("remarks")} />
          </Field>
        </div>
      </Card>

      <Card
        title={`Lines (${fields.length})`}
        actions={
          <button type="button" className="btn-secondary btn-sm" onClick={() => append(blankLine())}>
            <Plus className="h-3.5 w-3.5" /> Add line
          </button>
        }
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead>
              <tr>
                <th className="th w-8">#</th>
                <th className="th w-40">Series Name</th>
                <th className="th min-w-[16rem]">Colour Name</th>
                <th className="th w-32">Size</th>
                <th className="th w-28">Thickness</th>
                <th className="th w-32">Finish</th>
                {kind === "ADJUSTMENT" && <th className="th w-24">Direction</th>}
                <th className="th w-24 text-right">Quantity</th>
                <th className="th w-28 text-right">Current → New</th>
                <th className="th min-w-[10rem]">Remarks</th>
                <th className="th w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {fields.map((f, i) => {
                const l = lines[i] ?? {};
                const le = e.lines?.[i];
                const key = l.colourId ? stockKey(l.colourId, l.size ?? "", l.thickness ?? "", l.finish ?? "") : null;
                const cur = key ? stock[key] ?? 0 : null;
                const qty = Number(l.quantity) || 0;
                const next = cur == null ? null : cur + (l.direction === "OUT" && kind === "ADJUSTMENT" ? -qty : qty);
                return (
                  <tr key={f.key} className="align-top">
                    <td className="td text-xs text-gray-400">{i + 1}</td>
                    <td className="td">
                      <select className="input input-sm" aria-label="Series Name" value={l.seriesId ?? ""} onChange={(ev) => pickSeries(i, ev.target.value)}>
                        <option value="">All series</option>
                        {series.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="td">
                      <ColourPicker
                        colours={l.seriesId ? colours.filter((c) => c.seriesId === l.seriesId) : colours}
                        value={l.colourId}
                        onChange={(id) => pickColour(i, id)}
                        onAddNew={(name) => setAddFor({ index: i, name, seriesId: l.seriesId || undefined })}
                        invalid={!!le?.colourId}
                      />
                      {le?.colourId && <p className="field-error">{le.colourId.message}</p>}
                    </td>
                    <td className="td">
                      <SpecSelect options={specs.sizes} value={l.size ?? ""} onChange={(v) => form.setValue(`lines.${i}.size`, v)} invalid={!!le?.size} placeholder="Size" />
                      {le?.size && <p className="field-error">{le.size.message}</p>}
                    </td>
                    <td className="td">
                      <SpecSelect options={specs.thicknesses} value={l.thickness ?? ""} onChange={(v) => form.setValue(`lines.${i}.thickness`, v)} invalid={!!le?.thickness} placeholder="Thickness" />
                      {le?.thickness && <p className="field-error">{le.thickness.message}</p>}
                    </td>
                    <td className="td">
                      <SpecSelect options={specs.finishes} value={l.finish ?? ""} onChange={(v) => form.setValue(`lines.${i}.finish`, v)} invalid={!!le?.finish} placeholder="Finish" />
                      {le?.finish && <p className="field-error">{le.finish.message}</p>}
                    </td>
                    {kind === "ADJUSTMENT" && (
                      <td className="td">
                        <select className="input input-sm" {...form.register(`lines.${i}.direction`)}>
                          <option value="IN">+ Add</option>
                          <option value="OUT">− Remove</option>
                        </select>
                      </td>
                    )}
                    <td className="td">
                      <input type="number" min={1} className="input input-sm text-right" aria-invalid={!!le?.quantity} {...form.register(`lines.${i}.quantity`)} />
                      {le?.quantity && <p className="field-error">{le.quantity.message}</p>}
                    </td>
                    <td className={cn("td num text-xs", next != null && next < 0 && "font-semibold text-red-600")}>
                      {cur == null ? "—" : `${cur} → ${next}`}
                      {next != null && next < 0 && <div>Not enough stock</div>}
                    </td>
                    <td className="td">
                      <input className="input input-sm" {...form.register(`lines.${i}.remarks`)} />
                    </td>
                    <td className="td">
                      <button type="button" className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" disabled={fields.length === 1} onClick={() => remove(i)}>
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {e.lines?.message && <p className="field-error px-4 pb-3">{e.lines.message}</p>}
      </Card>

      <div className="flex items-center justify-end gap-3">
        <span className="text-sm text-gray-500">
          {totalIn > 0 && <>+{totalIn.toLocaleString("en-IN")} pcs </>}
          {totalOut > 0 && <>−{totalOut.toLocaleString("en-IN")} pcs</>}
        </span>
        <button type="submit" className="btn-primary">
          <Save className="h-4 w-4" /> Review & save
        </button>
      </div>

      <ConfirmDialog
        open={!!confirming}
        onClose={() => !saving && setConfirming(null)}
        onConfirm={() => confirming && save(confirming)}
        busy={saving}
        title="Save stock entry?"
        confirmLabel="Save entry"
        message={
          <>
            {confirming?.lines.length} line(s) will be posted to the stock ledger
            {totalIn > 0 && <> (+{totalIn} pcs)</>}
            {totalOut > 0 && <> (−{totalOut} pcs)</>}. Stock entries can&apos;t be edited afterwards — mistakes are corrected with an adjustment.
          </>
        }
      />
      <AddColourDialog
        open={!!addFor}
        initialName={addFor?.name}
        initialSeriesId={addFor?.seriesId}
        onClose={() => setAddFor(null)}
        series={series}
        onAdded={(c) => {
          setColours((l) => [...l, c]);
          if (addFor) {
            form.setValue(`lines.${addFor.index}.seriesId`, c.seriesId);
            form.setValue(`lines.${addFor.index}.colourId`, c.id, { shouldValidate: true });
          }
        }}
      />
    </form>
  );
}

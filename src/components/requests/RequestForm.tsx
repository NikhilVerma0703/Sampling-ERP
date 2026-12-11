"use client";

// Sampling Request Form.
// 1. Request details (date, customer, salesperson).
// 2. ONE unified Colour Name field (multi-select, Series → Code → Name).
// 3. For EVERY selected colour, its own specification card. Each card can hold
//    several specifications (size / thickness / finish / quantity) — nothing is
//    shared between colours unless the In-charge explicitly copies it.

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Control, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Copy, Download, Plus, Save, Trash2, X } from "lucide-react";
import { createRequestAction } from "@/app/actions/requests";
import { AddColourDialog } from "@/components/colours/AddColourDialog";
import { ColourMultiSelect } from "@/components/colours/ColourMultiSelect";
import type { PickerColour } from "@/components/colours/colour-search";
import { Card, Field } from "@/components/ui/basics";
import { lineAvailability } from "@/lib/domain/availability";
import { colourLabel } from "@/lib/domain/colours";
import { normaliseFinish, normaliseSize, normaliseThickness } from "@/lib/domain/normalize";
import { cn } from "@/lib/utils";
import { requestFormSchema, type RequestFormInput } from "@/lib/validation/schemas";
import { SpecSelect } from "./SpecSelect";

export type SpecLists = { sizes: string[]; thicknesses: string[]; finishes: string[] };

/**
 * After Save: "stay" clears the form for the next request (Request Intake → Request Form);
 * "list" goes to All Requests, where the new request is highlighted at the top (Add Manual Request).
 */
export type AfterSave = "stay" | "list";

type Props = {
  colours: PickerColour[];
  series: { id: string; name: string }[];
  specs: SpecLists;
  /** Stock balance by "colourId|sizeKey|thicknessKey|finishKey". */
  stock: Record<string, number>;
  /** Salesperson names already on requests, offered as suggestions so a name is spelt the same way every time. */
  salespersons?: string[];
  today: string;
  afterSave?: AfterSave;
};

const emptySpec = () => ({ size: "", thickness: "", finish: "", quantity: "" as unknown as number, remarks: "" });

export function stockKey(colourId: string, size: string, thickness: string, finish: string): string | null {
  const a = normaliseSize(size), b = normaliseThickness(thickness), c = normaliseFinish(finish);
  if (!a.ok || !b.ok || !c.ok) return null;
  return `${colourId}|${a.spec.key}|${b.spec.key}|${c.spec.key}`;
}

export function RequestForm({ colours: initialColours, series, specs, stock, salespersons = [], today, afterSave = "stay" }: Props) {
  const router = useRouter();
  const [colours, setColours] = useState(initialColours);
  const [addOpen, setAddOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; requestNo: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const byId = useMemo(() => new Map(colours.map((c) => [c.id, c])), [colours]);

  const form = useForm<RequestFormInput>({
    resolver: zodResolver(requestFormSchema),
    defaultValues: { requestDate: today, customerName: "", salesperson: "", remarks: "", colours: [] },
    mode: "onTouched",
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "colours", keyName: "key" });
  const selectedIds = (useWatch({ control: form.control, name: "colours" }) ?? []).map((c) => c.colourId);

  const onSelectionChange = (ids: string[]) => {
    const keep = new Set(ids);
    // Remove deselected colours (from the end so indexes stay valid).
    const toRemove = fields.map((f, i) => (keep.has(f.colourId) ? -1 : i)).filter((i) => i >= 0);
    if (toRemove.length) remove(toRemove);
    const have = new Set(fields.map((f) => f.colourId));
    const added = ids.filter((id) => !have.has(id));
    if (added.length) append(added.map((colourId) => ({ colourId, specs: [emptySpec()] })), { shouldFocus: false });
  };

  /** Copies the first colour's first specification into every EMPTY specification. Explicit, never automatic. */
  const fillEmptyFromFirst = () => {
    const all = form.getValues("colours");
    const src = all[0]?.specs[0];
    if (!src || !src.size || !src.thickness || !src.finish) {
      toast.error("Fill the first colour's size, thickness and finish first.");
      return;
    }
    let n = 0;
    all.forEach((c, ci) =>
      c.specs.forEach((s, si) => {
        if (!s.size && !s.thickness && !s.finish) {
          form.setValue(`colours.${ci}.specs.${si}.size`, src.size);
          form.setValue(`colours.${ci}.specs.${si}.thickness`, src.thickness);
          form.setValue(`colours.${ci}.specs.${si}.finish`, src.finish);
          if (!s.quantity && src.quantity) form.setValue(`colours.${ci}.specs.${si}.quantity`, src.quantity);
          n++;
        }
      }),
    );
    toast.success(n ? `Filled ${n} empty specification(s). Each one can still be edited on its own.` : "No empty specifications to fill.");
  };

  // A second Save while the first is on its way must not create the request twice.
  const savingRef = useRef(false);
  const submit = form.handleSubmit(async (values) => {
    if (savingRef.current) return;
    savingRef.current = true;
    const res = await createRequestAction(values).finally(() => {
      savingRef.current = false;
    });
    if (!res.ok) {
      toast.error(res.error);
      for (const [k, m] of Object.entries(res.fieldErrors ?? {})) form.setError(k as never, { message: m });
      return;
    }
    if (afterSave === "list") {
      toast.success(`${res.data.requestNo} saved: it is at the top of All Requests`);
      // Stay locked while All Requests loads, so the request can't be saved twice.
      savingRef.current = true;
      router.push(`/requests?new=${encodeURIComponent(res.data.id)}`);
      return;
    }
    toast.success(res.message);
    setSaved(res.data);
    form.reset({ requestDate: values.requestDate, customerName: "", salesperson: "", remarks: "", colours: [] });
  });

  const downloadExcel = async () => {
    const v = form.getValues();
    const body = {
      requestDate: /^\d{4}-\d{2}-\d{2}$/.test(v.requestDate ?? "") ? v.requestDate : null,
      customerName: v.customerName,
      salesperson: v.salesperson,
      remarks: v.remarks || null,
      lines: v.colours.flatMap((c) => {
        const colour = byId.get(c.colourId);
        return c.specs.map((s) => ({
          series: colour?.seriesName ?? "",
          colour: colour ? colourLabel(colour) : "",
          size: s.size,
          thickness: s.thickness,
          finish: s.finish,
          quantity: Number(s.quantity) || null,
          remarks: s.remarks ?? "",
        }));
      }),
    };
    setDownloading(true);
    try {
      const res = await fetch("/api/templates/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Sampling-Request-${(v.customerName || "form").replace(/[^\w-]+/g, "_")}-${v.requestDate}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      toast.error("Could not create the Excel file.");
    } finally {
      setDownloading(false);
    }
  };

  const err = form.formState.errors;
  const totalSpecs = (useWatch({ control: form.control, name: "colours" }) ?? []).reduce((s, c) => s + (c.specs?.length ?? 0), 0);

  return (
    <form onSubmit={submit} className="space-y-5">
      {saved && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>
            Request <b>{saved.requestNo}</b> was saved. Availability is calculated on the request page.
          </span>
          <span className="flex gap-2">
            <Link href={`/requests/${saved.id}`} className="btn-secondary btn-sm">
              Open {saved.requestNo}
            </Link>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setSaved(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      <Card title="A. Request Details">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Date of Request" required error={err.requestDate?.message}>
            <input type="date" className="input" aria-invalid={!!err.requestDate} {...form.register("requestDate")} />
          </Field>
          <Field label="Customer Name" required error={err.customerName?.message}>
            <input className="input" aria-invalid={!!err.customerName} placeholder="Customer / project" {...form.register("customerName")} />
          </Field>
          <Field label="Requested By" required error={err.salesperson?.message}>
            <input className="input" aria-invalid={!!err.salesperson} placeholder="Name" list="salesperson-names" autoComplete="off" {...form.register("salesperson")} />
            <datalist id="salesperson-names">
              {salespersons.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </div>
      </Card>

      <Card
        title="B. Colour Name"
        actions={<span className="text-xs text-gray-500">{selectedIds.length} colour(s) · {totalSpecs} specification(s)</span>}
      >
        <ColourMultiSelect
          colours={colours}
          selected={selectedIds}
          onChange={onSelectionChange}
          onAddNew={(typed) => setAddOpen(typed)}
          invalid={!!err.colours?.message || !!err.colours?.root?.message}
        />
        <p className="field-error">{err.colours?.message ?? err.colours?.root?.message}</p>
        <p className="mt-2 rounded-md bg-brand-50 px-3 py-2 text-xs text-brand-800 ring-1 ring-inset ring-brand-100">
          <span className="font-semibold">Note: Select/enter the Colour Name first. The corresponding Series Name will be populated automatically.</span> A colour name used in more than one series is shown under each series, with its code: pick the one you need.
        </p>
        <p className="mt-2 text-xs text-gray-500">
          Search by name, code or series. Each selected colour gets its own specification card below — sizes, thicknesses, finishes and quantities are entered separately for every colour.
        </p>
      </Card>

      {fields.length > 0 && (
        <Card
          title="C. Specifications for each colour"
          actions={
            fields.length > 1 && (
              <button type="button" className="btn-secondary btn-sm" onClick={fillEmptyFromFirst} title="Only fills specifications that are still empty">
                <Copy className="h-3.5 w-3.5" /> Fill empty specs from first colour
              </button>
            )
          }
          bodyClassName="p-0"
        >
          <div className="hidden grid-cols-[minmax(0,1fr)_7.5rem_7rem_7.5rem_6rem_6.5rem_2rem] gap-2 border-b border-gray-100 bg-gray-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 lg:grid">
            <span>Remarks</span>
            <span>Size (in)</span>
            <span>Thickness</span>
            <span>Finish</span>
            <span className="text-right">Quantity</span>
            <span className="text-right">In stock</span>
            <span />
          </div>
          <div className="divide-y divide-gray-100">
            {fields.map((f, ci) => (
              <ColourCard
                key={f.key}
                index={ci}
                colour={byId.get(f.colourId)}
                form={form}
                control={form.control}
                specs={specs}
                stock={stock}
                onRemove={() => remove(ci)}
              />
            ))}
          </div>
        </Card>
      )}

      <Card title="Remarks">
        <textarea className="input min-h-[70px]" placeholder="Anything else about this request (optional)" {...form.register("remarks")} />
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        {afterSave === "list" && (
          <Link href="/requests" className="btn-ghost mr-auto">
            Cancel
          </Link>
        )}
        <button type="button" className="btn-secondary" onClick={downloadExcel} disabled={downloading || fields.length === 0}>
          <Download className="h-4 w-4" /> {downloading ? "Preparing…" : "Download as Excel"}
        </button>
        <button type="submit" className="btn-primary" disabled={form.formState.isSubmitting}>
          <Save className="h-4 w-4" /> {form.formState.isSubmitting ? "Saving…" : "Save Request"}
        </button>
      </div>

      <AddColourDialog
        open={addOpen !== null}
        initialName={addOpen ?? ""}
        onClose={() => setAddOpen(null)}
        series={series}
        onAdded={(c) => {
          setColours((list) => [...list, { ...c, status: c.status }]);
          onSelectionChange([...selectedIds, c.id]);
        }}
      />
    </form>
  );
}

function ColourCard({
  index,
  colour,
  form,
  control,
  specs,
  stock,
  onRemove,
}: {
  index: number;
  colour: PickerColour | undefined;
  form: UseFormReturn<RequestFormInput>;
  control: Control<RequestFormInput>;
  specs: SpecLists;
  stock: Record<string, number>;
  onRemove: () => void;
}) {
  const { fields, append, remove } = useFieldArray({ control, name: `colours.${index}.specs`, keyName: "key" });
  const values = useWatch({ control, name: `colours.${index}.specs` }) ?? [];
  const errs = form.formState.errors.colours?.[index]?.specs;

  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-700">{index + 1}</span>
        {/* Series before the Colour Name, as on the Request Form (Excel): filled in from the colour picked. */}
        <span
          className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700"
          title="Series: filled in automatically from the Colour Name"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Series</span>
          {colour?.seriesName ?? "—"}
        </span>
        <span className="font-medium text-gray-900">{colour?.name ?? "Unknown colour"}</span>
        <span className="text-xs text-gray-500">{colour?.code ? `Code ${colour.code}` : "no code"}</span>
        {colour?.status === "DISCONTINUED" && <span className="rounded bg-amber-50 px-1.5 text-[10px] font-semibold uppercase text-amber-700">Discontinued</span>}
        <span className="ml-auto flex gap-1">
          <button type="button" className="btn-ghost btn-sm" onClick={() => append(emptySpec())}>
            <Plus className="h-3.5 w-3.5" /> Add specification
          </button>
          <button type="button" className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={onRemove} title="Remove this colour">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      <div className="space-y-2">
        {fields.map((f, si) => {
          const v = values[si] ?? {};
          const e = errs?.[si];
          const key = colour ? stockKey(colour.id, v.size ?? "", v.thickness ?? "", v.finish ?? "") : null;
          const onHand = key ? stock[key] ?? 0 : null;
          const qty = Number(v.quantity) || 0;
          const a = onHand != null && qty > 0 ? lineAvailability(qty, 0, onHand) : null;
          const path = `colours.${index}.specs.${si}` as const;
          return (
            <div key={f.key} className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50/70 p-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_7.5rem_7rem_7.5rem_6rem_6.5rem_2rem] lg:items-start lg:bg-transparent lg:p-0">
              <input className="input input-sm col-span-2 sm:col-span-4 lg:col-span-1" placeholder="Remarks (optional)" {...form.register(`${path}.remarks`)} />
              <div>
                <SpecSelect options={specs.sizes} value={v.size ?? ""} onChange={(x) => form.setValue(`${path}.size`, x, { shouldValidate: !!e?.size })} invalid={!!e?.size} placeholder="Size" otherPlaceholder="e.g. 12x24" />
                {e?.size && <p className="field-error">{e.size.message}</p>}
              </div>
              <div>
                <SpecSelect options={specs.thicknesses} value={v.thickness ?? ""} onChange={(x) => form.setValue(`${path}.thickness`, x, { shouldValidate: !!e?.thickness })} invalid={!!e?.thickness} placeholder="Thickness" otherPlaceholder="e.g. 15mm" />
                {e?.thickness && <p className="field-error">{e.thickness.message}</p>}
              </div>
              <div>
                <SpecSelect options={specs.finishes} value={v.finish ?? ""} onChange={(x) => form.setValue(`${path}.finish`, x, { shouldValidate: !!e?.finish })} invalid={!!e?.finish} placeholder="Finish" otherPlaceholder="e.g. Matt" />
                {e?.finish && <p className="field-error">{e.finish.message}</p>}
              </div>
              <div>
                <input type="number" min={1} step={1} inputMode="numeric" className="input input-sm text-right" placeholder="Qty" aria-invalid={!!e?.quantity} {...form.register(`${path}.quantity`)} />
                {e?.quantity && <p className="field-error">{e.quantity.message}</p>}
              </div>
              <div className={cn("flex h-[34px] items-center justify-end text-xs tabular-nums", !a && "text-gray-400")}>
                {onHand == null ? (
                  "—"
                ) : (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 font-medium",
                      !a ? "bg-gray-100 text-gray-600" : a.state === "AVAILABLE" ? "bg-emerald-50 text-emerald-700" : a.state === "PARTIAL" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700",
                    )}
                    title={a && a.shortage > 0 ? `Short by ${a.shortage}` : undefined}
                  >
                    {onHand.toLocaleString("en-IN")} pcs
                  </span>
                )}
              </div>
              <button
                type="button"
                className="grid h-[34px] place-items-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                onClick={() => remove(si)}
                disabled={fields.length === 1}
                title={fields.length === 1 ? "A colour needs at least one specification — remove the colour instead" : "Remove this specification"}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

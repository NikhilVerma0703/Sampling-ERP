"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { addColourAction } from "@/app/actions/colours";
import { Field } from "@/components/ui/basics";
import { Modal } from "@/components/ui/Modal";
import type { ColourDto } from "@/lib/server/colours";
import { newColourSchema, type NewColourInput } from "@/lib/validation/schemas";

/**
 * Adds a new colour (existing or new series, optional code) without changing
 * any existing master data. Duplicates are refused by the server.
 */
export function AddColourDialog({
  open,
  onClose,
  series,
  onAdded,
  initialName,
  initialSeriesId,
}: {
  open: boolean;
  onClose: () => void;
  series: { id: string; name: string }[];
  onAdded: (c: ColourDto) => void;
  initialName?: string;
  /** Pre-selects this series (e.g. the one already picked on the line). */
  initialSeriesId?: string;
}) {
  const [newSeries, setNewSeries] = useState(series.length === 0);
  const form = useForm<NewColourInput>({
    resolver: zodResolver(newColourSchema),
    defaultValues: { seriesId: initialSeriesId || series[0]?.id || "", seriesName: "", code: "", name: initialName ?? "" },
  });
  useEffect(() => {
    if (open) {
      form.reset({ seriesId: initialSeriesId || series[0]?.id || "", seriesName: "", code: "", name: initialName ?? "" });
      setNewSeries(series.length === 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialName, initialSeriesId]);

  const submit = form.handleSubmit(async (values) => {
    const res = await addColourAction({ ...values, seriesId: newSeries ? null : values.seriesId, seriesName: newSeries ? values.seriesName : null });
    if (!res.ok) {
      toast.error(res.error);
      for (const [k, m] of Object.entries(res.fieldErrors ?? {})) form.setError(k as keyof NewColourInput, { message: m });
      return;
    }
    toast.success(res.message);
    onAdded(res.data);
    onClose();
  });

  const err = form.formState.errors;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add New Colour"
      description="Adds a colour to the master. Existing colours are not changed."
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Adding…" : "Add colour"}
          </button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Series" required error={err.seriesId?.message ?? err.seriesName?.message}>
          {newSeries ? (
            <input className="input" placeholder="New series name" {...form.register("seriesName")} autoFocus />
          ) : (
            <select className="input" {...form.register("seriesId")}>
              {series.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {series.length > 0 && (
            <button type="button" className="mt-1 text-xs text-brand hover:underline" onClick={() => setNewSeries((v) => !v)}>
              {newSeries ? "Choose an existing series" : "+ New series"}
            </button>
          )}
        </Field>
        <Field label="Colour Code" hint="Optional — some colours have no code" error={err.code?.message}>
          <input className="input" placeholder="e.g. 3064" {...form.register("code")} />
        </Field>
        <Field label="Colour Name" required error={err.name?.message}>
          <input className="input" placeholder="e.g. Aurora Mist" {...form.register("name")} autoFocus={!newSeries} />
        </Field>
      </form>
    </Modal>
  );
}

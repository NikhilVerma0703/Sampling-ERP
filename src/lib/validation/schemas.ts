// Zod schemas shared by the forms (React Hook Form resolver) and the server
// actions (which re-parse every input — the browser is never trusted).

import { z } from "zod";
import { MAX_LINE_QTY, REQUEST_STATUSES, TRANSPORT_MODES } from "@/lib/domain/constants";
import { parseDateInput } from "@/lib/domain/dates";
import { normaliseFinish, normaliseSize, normaliseThickness } from "@/lib/domain/normalize";

const trimmed = (max: number, label: string) =>
  z.string({ required_error: `${label} is required` }).trim().max(max, `${label}: max ${max} characters`);

export const isoDate = z
  .string({ required_error: "Date is required" })
  .trim()
  .refine((v) => parseDateInput(v) !== null, "Enter a valid date")
  .transform((v) => parseDateInput(v)!);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Max ${max} characters`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const quantitySchema = z.coerce
  .number({ invalid_type_error: "Enter a number" })
  .int("Whole numbers only")
  .min(1, "At least 1")
  .max(MAX_LINE_QTY, `Max ${MAX_LINE_QTY}`);

const specText = (fn: typeof normaliseSize, label: string) =>
  z
    .string({ required_error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .superRefine((v, ctx) => {
      const r = fn(v);
      if (!r.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.message });
    });

export const sizeSchema = specText(normaliseSize, "Size");
export const thicknessSchema = specText(normaliseThickness, "Thickness");
export const finishSchema = specText(normaliseFinish, "Finish");

// ── Request form: colours, each with one or more specifications ──
export const specEntrySchema = z.object({
  size: sizeSchema,
  thickness: thicknessSchema,
  finish: finishSchema,
  quantity: quantitySchema,
  remarks: optionalText(500),
});

export const requestFormSchema = z
  .object({
    requestDate: isoDate,
    customerName: trimmed(200, "Customer Name").min(1, "Customer Name is required"),
    salesperson: trimmed(120, "Requested By").min(1, "Requested By is required"),
    remarks: optionalText(1000),
    colours: z
      .array(
        z.object({
          colourId: z.string().min(1),
          specs: z.array(specEntrySchema).min(1, "Add at least one specification"),
        }),
      )
      .min(1, "Select at least one colour")
      .max(300, "At most 300 colours per request"),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.colours.forEach((c, ci) => {
      if (seen.has(c.colourId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["colours", ci, "colourId"], message: "This colour is selected twice" });
      }
      seen.add(c.colourId);
      const specKeys = new Set<string>();
      c.specs.forEach((s, si) => {
        const a = normaliseSize(s.size), b = normaliseThickness(s.thickness), f = normaliseFinish(s.finish);
        if (!a.ok || !b.ok || !f.ok) return;
        const k = `${a.spec.key}|${b.spec.key}|${f.spec.key}`;
        if (specKeys.has(k)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["colours", ci, "specs", si, "size"],
            message: "Same size, thickness and finish already entered for this colour — combine the quantities",
          });
        }
        specKeys.add(k);
      });
    });
  });

export type RequestFormInput = z.input<typeof requestFormSchema>;
export type RequestFormValues = z.output<typeof requestFormSchema>;

// ── Request edit (management) ──
const requestFields = z.object({
  requestDate: isoDate,
  customerName: trimmed(200, "Customer Name").min(1, "Customer Name is required"),
  salesperson: trimmed(120, "Requested By").min(1, "Requested By is required"),
  status: z.enum(REQUEST_STATUSES).nullable().optional().transform((v) => v ?? null),
  statusOther: optionalText(80),
  transportMode: z.enum(TRANSPORT_MODES).nullable().optional().transform((v) => v ?? null),
  trackingNumber: optionalText(80),
  handPersonName: optionalText(120),
  transportOther: optionalText(120),
  remarks: optionalText(2000),
});
const refineRequestFields = (v: z.output<typeof requestFields>, ctx: z.RefinementCtx) => {
  if (v.status === "OTHER" && !v.statusOther) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["statusOther"], message: "Describe the status" });
  if (v.transportMode === "OTHER" && !v.transportOther) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["transportOther"], message: "Describe the transport method" });
  }
};

export const requestUpdateSchema = requestFields.superRefine(refineRequestFields);
export type RequestUpdateInput = z.input<typeof requestUpdateSchema>;

/** The whole request from the Edit dialog: fields plus every colour line (lines left out are removed). */
export const requestEditSchema = requestFields
  .extend({
    lines: z
      .array(
        z.object({
          id: z.string().min(1).nullable().optional().transform((v) => v ?? null),
          colourId: z.string({ required_error: "Pick a colour" }).min(1, "Pick a colour"),
          size: sizeSchema,
          thickness: thicknessSchema,
          finish: finishSchema,
          quantity: quantitySchema,
          remarks: optionalText(500),
        }),
      )
      .min(1, "Add at least one colour line")
      .max(300, "At most 300 lines per request"),
    knownLineIds: z.array(z.string().min(1)).max(1000),
  })
  .superRefine(refineRequestFields);

export const deleteRequestSchema = z.object({
  id: z.string().min(1),
  stock: z.enum(["KEEP", "RETURN"]).optional(),
});

export const requestPatchSchema = z.object({
  status: z.enum(REQUEST_STATUSES).optional(),
  statusOther: optionalText(80),
  transportMode: z.enum(TRANSPORT_MODES).nullable().optional(),
  trackingNumber: optionalText(80),
  handPersonName: optionalText(120),
  transportOther: optionalText(120),
  remarks: optionalText(2000),
});

export const itemEditSchema = z.object({
  colourId: z.string().min(1, "Pick a colour"),
  size: sizeSchema,
  thickness: thicknessSchema,
  finish: finishSchema,
  quantity: quantitySchema,
  remarks: optionalText(500),
});

// ── Dispatch ──
export const dispatchSchema = z
  .object({
    requestId: z.string().min(1),
    idempotencyKey: z.string().min(8).max(100),
    dispatchDate: isoDate,
    transportMode: z.enum(TRANSPORT_MODES).nullable().optional().transform((v) => v ?? null),
    trackingNumber: optionalText(80),
    handPersonName: optionalText(120),
    transportOther: optionalText(120),
    remarks: optionalText(1000),
    markDispatched: z.boolean().default(true),
    lines: z.array(z.object({ requestItemId: z.string().min(1), quantity: z.coerce.number().int().min(0).max(MAX_LINE_QTY) })).min(1),
  })
  .superRefine((v, ctx) => {
    if (v.transportMode === "OTHER" && !v.transportOther) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["transportOther"], message: "Describe the transport method" });
    }
  });
export type DispatchFormInput = z.input<typeof dispatchSchema>;

// ── Colour master ──
export const newColourSchema = z
  .object({
    seriesId: z.string().optional().nullable(),
    seriesName: optionalText(60),
    code: z
      .string()
      .trim()
      .max(20)
      .regex(/^[A-Za-z0-9-]*$/, "Letters, digits and '-' only")
      .optional()
      .nullable()
      .transform((v) => (v ? v : null)),
    name: trimmed(80, "Colour Name").min(1, "Colour Name is required"),
  })
  .refine((v) => !!v.seriesId || !!v.seriesName, { path: ["seriesName"], message: "Pick a series or type a new one" });
export type NewColourInput = z.input<typeof newColourSchema>;

export const colourEditSchema = z.object({
  /** An existing series picked from the list, or… */
  seriesId: z.string().optional().nullable(),
  /** …a series name typed in (matched to an existing series, or added). */
  seriesName: optionalText(60),
  name: trimmed(80, "Colour Name").min(1, "Colour Name is required"),
  code: z.string().trim().max(20).regex(/^[A-Za-z0-9-]*$/, "Letters, digits and '-' only").optional().nullable().transform((v) => (v ? v : null)),
  status: z.enum(["ACTIVE", "DISCONTINUED"]),
  notes: optionalText(500),
});

// ── Stock entry ──
export const stockEntrySchema = z.object({
  kind: z.enum(["OPENING", "RECEIPT", "ADJUSTMENT"]),
  entryDate: isoDate,
  reference: optionalText(120),
  remarks: optionalText(500),
  lines: z
    .array(
      z.object({
        /** The series picked first; the colour must belong to it. */
        seriesId: z.string().optional(),
        colourId: z.string().min(1, "Pick a colour"),
        size: sizeSchema,
        thickness: thicknessSchema,
        finish: finishSchema,
        quantity: quantitySchema,
        direction: z.enum(["IN", "OUT"]).default("IN"),
        remarks: optionalText(300),
      }),
    )
    .min(1, "Add at least one line")
    .max(500),
});
export type StockEntryFormInput = z.input<typeof stockEntrySchema>;

/** Flattens Zod errors into { "colours.0.specs.1.size": "message" } for the ActionResult. */
export function zodFieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = i.path.join(".");
    if (!out[k]) out[k] = i.message;
  }
  return out;
}

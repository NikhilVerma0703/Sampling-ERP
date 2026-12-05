// Validation of stock-entry lines (manual form and Excel upload). Same idea as
// request rows: pure, run in the browser for feedback and again on the server.

import type { ColourMatcher, ColourRef } from "./colours";
import { MAX_LINE_QTY, type SpecKindName } from "./constants";
import { cleanText, normKey, normaliseSpec, type SpecNormalised } from "./normalize";

export type StockRowInput = {
  rowNumber: number;
  /** Series Name column (Excel). When given, the colour must belong to it. */
  seriesText?: string;
  colourText: string;
  colourId?: string | null;
  size: string;
  thickness: string;
  finish: string;
  /** Positive number. For adjustments the direction is given separately. */
  quantity: string;
  /** Adjustments only: "IN" adds, "OUT" removes. */
  direction?: "IN" | "OUT";
  remarks: string;
};

export type StockRowValues = {
  colour: ColourRef;
  size: SpecNormalised;
  thickness: SpecNormalised;
  finish: SpecNormalised;
  quantity: number;
  direction: "IN" | "OUT";
  remarks: string | null;
};

export type StockRowResult = {
  rowNumber: number;
  input: StockRowInput;
  errors: { field: string; message: string }[];
  warnings: { field: string; message: string }[];
  values: StockRowValues | null;
  suggestions: ColourRef[];
};

export function validateStockRows(
  inputs: StockRowInput[],
  ctx: { matcher: ColourMatcher; knownSpecs: Set<string> },
): StockRowResult[] {
  const seen = new Map<string, number>();
  return inputs.map((input) => {
    const errors: StockRowResult["errors"] = [];
    const warnings: StockRowResult["warnings"] = [];
    let colour: ColourRef | null = null;
    let suggestions: ColourRef[] = [];
    if (input.colourId) {
      colour = ctx.matcher.get(input.colourId) ?? null;
      if (!colour) errors.push({ field: "colour", message: "Selected colour not found" });
    } else {
      const m = ctx.matcher.match(input.colourText, { series: input.seriesText });
      const series = cleanText(input.seriesText);
      if (m.ok && series && normKey(series) !== normKey(m.colour.seriesName)) {
        errors.push({ field: "colour", message: `"${m.colour.name}" is in series ${m.colour.seriesName}, not ${series}` });
        suggestions = [m.colour];
      } else if (m.ok) colour = m.colour;
      else {
        errors.push({ field: "colour", message: m.message });
        suggestions = m.suggestions;
      }
    }
    const specs: Partial<Record<SpecKindName, SpecNormalised>> = {};
    for (const [kind, field, raw] of [
      ["SIZE", "size", input.size],
      ["THICKNESS", "thickness", input.thickness],
      ["FINISH", "finish", input.finish],
    ] as const) {
      const r = normaliseSpec(kind, raw);
      if (!r.ok) errors.push({ field, message: r.message });
      else {
        specs[kind] = r.spec;
        if (!ctx.knownSpecs.has(`${kind}|${r.spec.key}`)) warnings.push({ field, message: `New ${field} "${r.spec.value}" will be added` });
      }
    }
    const qtyText = cleanText(input.quantity);
    const qty = Number(qtyText);
    if (!qtyText) errors.push({ field: "quantity", message: "Quantity is required" });
    else if (!/^\d+$/.test(qtyText) || !Number.isInteger(qty) || qty <= 0) errors.push({ field: "quantity", message: "Quantity must be a whole number of at least 1" });
    else if (qty > MAX_LINE_QTY) errors.push({ field: "quantity", message: `Quantity above ${MAX_LINE_QTY}` });

    let values: StockRowValues | null = null;
    if (errors.length === 0 && colour && specs.SIZE && specs.THICKNESS && specs.FINISH) {
      const key = `${colour.id}|${specs.SIZE.key}|${specs.THICKNESS.key}|${specs.FINISH.key}|${input.direction ?? "IN"}`;
      const first = seen.get(key);
      if (first != null) {
        errors.push({ field: "row", message: `Same colour and specification as row ${first} — combine them into one line` });
      } else {
        seen.set(key, input.rowNumber);
        values = {
          colour,
          size: specs.SIZE,
          thickness: specs.THICKNESS,
          finish: specs.FINISH,
          quantity: qty,
          direction: input.direction ?? "IN",
          remarks: cleanText(input.remarks) || null,
        };
      }
    }
    return { rowNumber: input.rowNumber, input, errors, warnings, values, suggestions };
  });
}

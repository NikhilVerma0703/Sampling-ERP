// Stock options for one requested colour line: the exact combination the
// salesperson asked for, plus EVERY other size / thickness / finish of the same
// colour that has stock. Pure, so the upload preview, the request page and the
// tests all use the same rule.
//
// Rules (from the Sampling In-charge's requirements):
// - Only the same colour is ever listed — never another colour.
// - Every spec with positive stock is listed, standard or custom.
// - Nothing is substituted or deducted: this is information for talking to
//   the salesperson. Stock moves only on a dispatch.

import { lineAvailability, type AvailabilityState } from "./availability";

export type SpecValue = { value: string; key: string };

/** One stocked combination of a colour, with its live balance. */
export type StockLine = {
  stockItemId: string;
  colourId: string;
  size: SpecValue;
  thickness: SpecValue;
  finish: SpecValue;
  quantity: number;
  /** Un-issued pieces of this combination on other open (status not set / Pending / Other) requests. */
  openDemand: number;
};

export type SpecField = "size" | "thickness" | "finish";

export type StockOption = StockLine & {
  /** Which specs differ from the request (empty = the exact combination). */
  differs: SpecField[];
};

export type StockAnalysis = {
  /** Pieces still to be covered (requested − already issued). */
  outstanding: number;
  /** Exact combination, when it has stock. */
  exact: StockOption | null;
  available: number;
  shortage: number;
  state: AvailabilityState;
  /** Other specifications of the same colour that have stock, closest first. */
  alternatives: StockOption[];
  /** Total pieces of this colour in stock, all specifications. */
  colourTotal: number;
  colourHasStock: boolean;
};

export type StockWant = {
  colourId: string;
  size: SpecValue;
  thickness: SpecValue;
  finish: SpecValue;
  quantity: number;
  issued?: number;
};

export const comboKeyOf = (colourId: string, size: SpecValue, thickness: SpecValue, finish: SpecValue) =>
  `${colourId}|${size.key}|${thickness.key}|${finish.key}`;

export function analyseStock(want: StockWant, lines: StockLine[]): StockAnalysis {
  const options: StockOption[] = [];
  for (const l of lines) {
    if (l.colourId !== want.colourId || l.quantity <= 0) continue;
    const differs: SpecField[] = [];
    if (l.size.key !== want.size.key) differs.push("size");
    if (l.thickness.key !== want.thickness.key) differs.push("thickness");
    if (l.finish.key !== want.finish.key) differs.push("finish");
    options.push({ ...l, differs });
  }
  const exact = options.find((o) => o.differs.length === 0) ?? null;
  const alternatives = options
    .filter((o) => o.differs.length > 0)
    // Closest first: fewer differences, then the most pieces, then by size name.
    .sort(
      (a, b) =>
        a.differs.length - b.differs.length ||
        b.quantity - a.quantity ||
        a.size.value.localeCompare(b.size.value, undefined, { numeric: true }) ||
        a.thickness.value.localeCompare(b.thickness.value, undefined, { numeric: true }) ||
        a.finish.value.localeCompare(b.finish.value),
    );
  const a = lineAvailability(want.quantity, want.issued ?? 0, exact?.quantity ?? 0);
  const colourTotal = options.reduce((s, o) => s + o.quantity, 0);
  return {
    outstanding: a.outstanding,
    exact,
    available: a.available,
    shortage: a.shortage,
    state: a.state,
    alternatives,
    colourTotal,
    colourHasStock: colourTotal > 0,
  };
}

/** Counts of lines per availability state, for summaries. */
export function countStates(analyses: StockAnalysis[]) {
  const c = { AVAILABLE: 0, PARTIAL: 0, UNAVAILABLE: 0, ISSUED: 0, withAlternatives: 0, shortageQty: 0 };
  for (const a of analyses) {
    c[a.state]++;
    if (a.shortage > 0 && a.alternatives.length > 0) c.withAlternatives++;
    c.shortageQty += a.shortage;
  }
  return c;
}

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

/**
 * What the In-charge sees for a requested line:
 *   AVAILABLE      the exact specification covers what is still to issue
 *   PARTIAL        the exact specification covers only part of it
 *   NOT_AVAILABLE  none of the exact specification, but other specifications of the same colour are in stock
 *   NO_STOCK       neither the exact specification nor any other specification of the colour is in stock
 *   ISSUED         nothing left to issue
 */
export type StockVerdict = "ISSUED" | "AVAILABLE" | "PARTIAL" | "NOT_AVAILABLE" | "NO_STOCK";

export const VERDICT_LABEL: Record<StockVerdict, string> = {
  ISSUED: "Issued",
  AVAILABLE: "Available",
  PARTIAL: "Partially available",
  NOT_AVAILABLE: "Not Available",
  NO_STOCK: "No Stock Available",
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
  verdict: StockVerdict;
  /** Alternatives are offered only when the exact specification can't cover what is still to issue. */
  showAlternatives: boolean;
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
  const short = a.state === "PARTIAL" || a.state === "UNAVAILABLE";
  const showAlternatives = short && alternatives.length > 0;
  const verdict: StockVerdict =
    a.state === "ISSUED" ? "ISSUED" : a.state === "AVAILABLE" ? "AVAILABLE" : a.state === "PARTIAL" ? "PARTIAL" : showAlternatives ? "NOT_AVAILABLE" : "NO_STOCK";
  return {
    outstanding: a.outstanding,
    exact,
    available: a.available,
    shortage: a.shortage,
    state: a.state,
    alternatives,
    colourTotal,
    colourHasStock: colourTotal > 0,
    verdict,
    showAlternatives,
  };
}

/** Counts of lines per availability state, for summaries. */
export function countStates(analyses: StockAnalysis[]) {
  const c = { AVAILABLE: 0, PARTIAL: 0, UNAVAILABLE: 0, ISSUED: 0, withAlternatives: 0, noStock: 0, shortageQty: 0 };
  for (const a of analyses) {
    c[a.state]++;
    if (a.showAlternatives) c.withAlternatives++;
    if (a.verdict === "NO_STOCK") c.noStock++;
    c.shortageQty += a.shortage;
  }
  return c;
}

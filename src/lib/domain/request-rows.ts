// Validation of request rows — one row = one colour/specification line.
//
// Used in two places with identical rules:
//   1. the upload preview in the browser (instant feedback while correcting), and
//   2. the server, which re-validates everything before it writes (server authority:
//      the browser's verdict is never trusted).
//
// Rows are grouped into parent requests by Request Date + Customer + Salesperson.

import { ColourMatcher, colourLabel, type ColourRef } from "./colours";
import { MAX_LINE_QTY, type SpecKindName } from "./constants";
import { parseDateInput } from "./dates";
import { cleanText, normKey, normaliseSpec, parseQuantity, type SpecNormalised } from "./normalize";

/** Editable form of one row. Everything is a string so it can be corrected in the preview. */
export type RowInput = {
  rowNumber: number;
  requestDate: string;
  customerName: string;
  salesperson: string;
  /** What the sheet says in the Colour Name cell (or the label of the colour picked while correcting). */
  colourText: string;
  /** Optional separate Series / Colour Code columns, if the sheet has them. */
  seriesText?: string;
  codeText?: string;
  /** Set when the In-charge picked the colour explicitly while correcting — wins over colourText. */
  colourId?: string | null;
  size: string;
  thickness: string;
  finish: string;
  quantity: string;
  remarks: string;
  /** Remarks for the whole request (the form's Request Remarks box), the same on each of its rows. */
  requestRemarks?: string;
};

export type RowField =
  | "requestDate" | "customerName" | "salesperson" | "colour" | "size" | "thickness" | "finish" | "quantity" | "remarks";

export type RowIssue = { field: RowField | "row"; message: string };

export type ValidRowValues = {
  requestDate: string;
  customerName: string;
  salesperson: string;
  colour: ColourRef;
  size: SpecNormalised;
  thickness: SpecNormalised;
  finish: SpecNormalised;
  quantity: number;
  remarks: string | null;
  requestRemarks: string | null;
};

export type RowResult = {
  rowNumber: number;
  input: RowInput;
  excluded: boolean;
  errors: RowIssue[];
  warnings: RowIssue[];
  colour: ColourRef | null;
  colourSuggestions: ColourRef[];
  values: ValidRowValues | null;
  groupKey: string | null;
};

export type GroupResult = {
  key: string;
  requestDate: string;
  customerName: string;
  salesperson: string;
  /** Request Remarks of the group's rows (distinct values joined), or null. */
  remarks: string | null;
  rowNumbers: number[];
  validLines: number;
  totalQty: number;
};

export type ValidationSummary = {
  totalRows: number;
  excludedRows: number;
  validRows: number;
  errorRows: number;
  requestCount: number;
  colourCount: number;
};

export type SpecRef = { kind: SpecKindName; value: string; valueKey: string };

export type ValidationContext = {
  matcher: ColourMatcher;
  /** Known spec options; values not among them get a "will be added" warning. */
  specs: SpecRef[];
};

export function groupKeyOf(date: string, customer: string, salesperson: string): string {
  return `${date}|${normKey(customer)}|${normKey(salesperson)}`;
}

export function validateRequestRows(
  inputs: RowInput[],
  excludedRows: ReadonlySet<number>,
  ctx: ValidationContext,
): { rows: RowResult[]; groups: GroupResult[]; summary: ValidationSummary } {
  const known = new Set(ctx.specs.map((s) => `${s.kind}|${s.valueKey}`));
  const rows: RowResult[] = inputs.map((input) => validateOne(input, excludedRows.has(input.rowNumber), ctx, known));

  // Duplicate colour+spec inside the same request: the second occurrence is an error that
  // names the first, so nothing is merged or dropped without the In-charge deciding.
  const firstSeen = new Map<string, number>();
  for (const r of rows) {
    if (r.excluded || !r.values || !r.groupKey) continue;
    const v = r.values;
    const k = `${r.groupKey}#${v.colour.id}|${v.size.key}|${v.thickness.key}|${v.finish.key}`;
    const first = firstSeen.get(k);
    if (first != null) {
      r.errors.push({
        field: "row",
        message: `Duplicate of row ${first}: same request, colour, size, thickness and finish. Merge the quantities into one row or exclude one.`,
      });
      r.values = null;
    } else firstSeen.set(k, r.rowNumber);
  }

  const groups = new Map<string, GroupResult>();
  for (const r of rows) {
    if (r.excluded || !r.groupKey) continue;
    const i = r.input;
    let g = groups.get(r.groupKey);
    if (!g) {
      g = {
        key: r.groupKey,
        requestDate: parseDateInput(i.requestDate) ?? i.requestDate,
        customerName: cleanText(i.customerName),
        salesperson: cleanText(i.salesperson),
        remarks: null,
        rowNumbers: [],
        validLines: 0,
        totalQty: 0,
      };
      groups.set(r.groupKey, g);
    }
    g.rowNumbers.push(r.rowNumber);
    const note = cleanText(i.requestRemarks);
    if (note && !(g.remarks ?? "").split(" · ").includes(note)) g.remarks = g.remarks ? `${g.remarks} · ${note}` : note;
    if (r.values) {
      g.validLines++;
      g.totalQty += r.values.quantity;
    }
  }

  const active = rows.filter((r) => !r.excluded);
  const colourIds = new Set(active.filter((r) => r.values).map((r) => r.values!.colour.id));
  return {
    rows,
    groups: Array.from(groups.values()),
    summary: {
      totalRows: rows.length,
      excludedRows: rows.length - active.length,
      validRows: active.filter((r) => r.errors.length === 0).length,
      errorRows: active.filter((r) => r.errors.length > 0).length,
      requestCount: groups.size,
      colourCount: colourIds.size,
    },
  };
}

function validateOne(input: RowInput, excluded: boolean, ctx: ValidationContext, known: Set<string>): RowResult {
  const errors: RowIssue[] = [];
  const warnings: RowIssue[] = [];

  const requestDate = parseDateInput(input.requestDate);
  if (!cleanText(input.requestDate)) errors.push({ field: "requestDate", message: "Request Date is required" });
  else if (!requestDate) errors.push({ field: "requestDate", message: `"${input.requestDate}" is not a valid date (use DD-MM-YYYY)` });

  const customerName = cleanText(input.customerName);
  if (!customerName) errors.push({ field: "customerName", message: "Customer Name is required" });
  else if (customerName.length > 200) errors.push({ field: "customerName", message: "Customer Name is too long" });

  const salesperson = cleanText(input.salesperson);
  if (!salesperson) errors.push({ field: "salesperson", message: "Requested By is required" });
  else if (salesperson.length > 120) errors.push({ field: "salesperson", message: "Requested By is too long" });

  let colour: ColourRef | null = null;
  let colourSuggestions: ColourRef[] = [];
  if (input.colourId) {
    colour = ctx.matcher.get(input.colourId) ?? null;
    if (!colour) errors.push({ field: "colour", message: "The selected colour no longer exists — pick it again" });
  } else {
    const m = ctx.matcher.match(input.colourText, { series: input.seriesText, code: input.codeText });
    const series = cleanText(input.seriesText);
    if (m.ok && series && normKey(series) !== normKey(m.colour.seriesName)) {
      // The Series column and the colour picked disagree (e.g. the series was changed after picking).
      errors.push({ field: "colour", message: `"${m.colour.name}" is in series ${m.colour.seriesName}, not ${series}` });
      colourSuggestions = [m.colour];
    } else if (m.ok) colour = m.colour;
    else {
      errors.push({ field: "colour", message: m.message });
      colourSuggestions = m.suggestions;
    }
  }
  if (colour?.status === "DISCONTINUED") {
    warnings.push({ field: "colour", message: `${colour.name} is marked discontinued in the colour master` });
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
      if (!known.has(`${kind}|${r.spec.key}`)) {
        warnings.push({ field, message: `New ${field} "${r.spec.value}" will be added to the options` });
      }
    }
  }

  const qty = parseQuantity(input.quantity, MAX_LINE_QTY);
  if (!qty.ok) errors.push({ field: "quantity", message: qty.message });

  const remarks = cleanText(input.remarks);
  if (remarks.length > 500) errors.push({ field: "remarks", message: "Remarks are too long (max 500 characters)" });
  const requestRemarks = cleanText(input.requestRemarks);
  if (requestRemarks.length > 1000) errors.push({ field: "row", message: "Request Remarks are too long (max 1000 characters)" });

  const groupKey = requestDate && customerName && salesperson ? groupKeyOf(requestDate, customerName, salesperson) : null;
  const values: ValidRowValues | null =
    errors.length === 0 && requestDate && colour && specs.SIZE && specs.THICKNESS && specs.FINISH && qty.ok
      ? {
          requestDate,
          customerName,
          salesperson,
          colour,
          size: specs.SIZE,
          thickness: specs.THICKNESS,
          finish: specs.FINISH,
          quantity: qty.value,
          remarks: remarks || null,
          requestRemarks: requestRemarks || null,
        }
      : null;

  return {
    rowNumber: input.rowNumber,
    input,
    excluded,
    errors,
    warnings,
    colour,
    colourSuggestions,
    values,
    groupKey,
  };
}

/** Stable fingerprint of a request's content, to detect the same request imported twice. */
export function requestFingerprint(
  requestDate: string,
  customerName: string,
  salesperson: string,
  lines: { colourId: string; sizeKey: string; thicknessKey: string; finishKey: string; quantity: number }[],
): string {
  const items = lines
    .map((l) => `${l.colourId}:${l.sizeKey}:${l.thicknessKey}:${l.finishKey}:${l.quantity}`)
    .sort()
    .join(",");
  return `${requestDate}|${normKey(customerName)}|${normKey(salesperson)}|${items}`;
}

export { colourLabel };

// The ONE definition of the Sampling Request Form layout. The Excel template
// (request-template.ts) is built from it and the upload parser
// (request-parser.ts) reads with it, so the form salespersons fill and the
// format the ERP imports can't drift apart.
//
//   Request Form sheet (same sections and fields as the web Request Form)
//     A. Request Details: each label sits ABOVE its input box
//     B. Colour Names & Specifications: a table, one row per colour + specification
//
// Forms handed out before version 3 put each value to the RIGHT of its label;
// the parser still reads those (see LEGACY_MARKERS).

import { normKey } from "@/lib/domain/normalize";

export const REQUEST_SHEET_NAME = "Request Form";
/** Written into every form (workbook keywords, the hidden Lists sheet and the form sheet itself). */
export const TEMPLATE_MARKER = "SAMPLING_REQUEST_FORM_V3";
/** Version 3 and later: each request detail's value is in the box BELOW its label. */
export const LABELS_ABOVE_MARKERS = [TEMPLATE_MARKER];
/** Earlier forms (value to the right of the label), still read the old way. */
export const LEGACY_MARKERS = ["SAMPLING_REQUEST_FORM_V2"];
export const FORM_VERSION = 3;

export type DetailField = "requestDate" | "customerName" | "salesperson" | "requestRemarks";

/** Request details at the top of the form. `synonyms` are the label texts the parser accepts (normalised). */
export const DETAIL_FIELDS: Record<DetailField, { label: string; required: boolean; synonyms: string[] }> = {
  requestDate: { label: "Date of Request", required: true, synonyms: ["date of request", "request date", "requested on", "date"] },
  customerName: { label: "Customer Name", required: true, synonyms: ["customer name", "customer", "client name", "client", "party name"] },
  salesperson: {
    label: "Salesperson",
    required: true,
    synonyms: ["salesperson", "sales person", "salesman", "sales executive", "sales rep", "requested by"],
  },
  requestRemarks: { label: "Request Remarks", required: false, synonyms: ["request remarks", "general remarks", "overall remarks"] },
};

export type LineColumnKey = "sno" | "series" | "colour" | "code" | "size" | "thickness" | "finish" | "quantity" | "remarks";

/**
 * The lines table, left to right. `auto` columns are filled by the form itself
 * (locked): S.No, and the Colour Code looked up from the colour picked.
 */
export const LINE_COLUMNS: readonly { key: LineColumnKey; header: string; width: number; auto?: boolean }[] = [
  { key: "sno", header: "S.No", width: 6, auto: true },
  { key: "series", header: "Series", width: 16 },
  { key: "colour", header: "Colour Name", width: 34 },
  { key: "code", header: "Colour Code", width: 11, auto: true },
  { key: "size", header: "Size (inches)", width: 12 },
  { key: "thickness", header: "Thickness", width: 11 },
  { key: "finish", header: "Finish Type", width: 12 },
  { key: "quantity", header: "Quantity (pcs)", width: 11 },
  { key: "remarks", header: "Remarks", width: 34 },
];

/** Empty, validated line rows in a blank form. More can be inserted inside the table (Excel copies the dropdowns). */
export const FORM_LINE_ROWS = 50;

/** The table starts in column B; column A (and the column after the table) is a narrow page margin. */
export const FIRST_COL = 2;
export const LAST_COL = FIRST_COL + LINE_COLUMNS.length - 1;

/**
 * Fixed rows in the generated form (1-based). The table heading must stay
 * within the first 20 rows: that's how far the parser looks for it.
 */
export const FORM = {
  title: 2,
  subtitle: 3,
  detailsHeading: 5,
  /** Date of Request · Customer Name · Salesperson labels, with their boxes on the next row and a hint below. */
  detailLabels: 6,
  detailInputs: 7,
  detailHints: 8,
  remarksLabel: 9,
  remarksInput: 10,
  linesHeading: 13,
  steps: 14,
  legend: 15,
  header: 16,
  firstLine: 17,
} as const;

/** Columns each request detail spans (label and box): the three details share the width, like the web form. */
export const DETAIL_SPANS: Record<DetailField, readonly [from: number, to: number]> = {
  requestDate: [FIRST_COL, FIRST_COL + 2], // B:D
  customerName: [FIRST_COL + 3, FIRST_COL + 6], // E:H
  salesperson: [FIRST_COL + 7, LAST_COL], // I:J
  requestRemarks: [FIRST_COL, LAST_COL], // B:J
};

export const colOf = (key: LineColumnKey) => FIRST_COL + LINE_COLUMNS.findIndex((c) => c.key === key);
export const headerOf = (key: LineColumnKey) => LINE_COLUMNS.find((c) => c.key === key)!.header;
/** The heading as the parser compares it. */
export const headerKey = (key: LineColumnKey) => normKey(headerOf(key));

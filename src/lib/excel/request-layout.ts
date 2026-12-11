// The ONE definition of the Sampling Request Form layout. The Excel template
// (request-template.ts) is built from it and the upload parser
// (request-parser.ts) reads with it, so the form salespersons fill and the
// format the ERP imports can't drift apart.
//
//   Request Form sheet (same sections and fields as the web Request Form)
//     A. Request Details: each label sits ABOVE its input box
//     B. Colour Names & Specifications: a table, one row per colour + specification
//
// The parser finds the labels and headings by their text, never by fixed rows,
// so every version 3 form reads the same way whatever its look (3.0 and the
// current redesign alike). Forms handed out before version 3 put each value to
// the RIGHT of its label; the parser still reads those (see LEGACY_MARKERS).

import { normKey } from "@/lib/domain/normalize";

export const REQUEST_SHEET_NAME = "Request Form";
/** Written into every form (workbook keywords, the hidden Lists sheet and the form sheet itself). */
export const TEMPLATE_MARKER = "SAMPLING_REQUEST_FORM_V3";
/** Version 3 and later: each request detail's value is in the box BELOW its label. */
export const LABELS_ABOVE_MARKERS = [TEMPLATE_MARKER];
/** Earlier forms (value to the right of the label), still read the old way. */
export const LEGACY_MARKERS = ["SAMPLING_REQUEST_FORM_V2"];
/** The version printed on the form. 3.x forms share the V3 marker: same fields, labels above their boxes. */
export const FORM_VERSION = "3.3";

export type DetailField = "requestDate" | "customerName" | "salesperson" | "requestRemarks";

/** Request details at the top of the form. `synonyms` are the label texts the parser accepts (normalised). */
export const DETAIL_FIELDS: Record<DetailField, { label: string; required: boolean; synonyms: string[] }> = {
  requestDate: { label: "Date of Request", required: true, synonyms: ["date of request", "request date", "requested on", "date"] },
  customerName: { label: "Customer Name", required: true, synonyms: ["customer name", "customer", "client name", "client", "party name"] },
  salesperson: {
    label: "Requested By",
    required: true,
    // "Salesperson" was the label up to form version 3.1: those forms are still read.
    synonyms: ["requested by", "salesperson", "sales person", "salesman", "sales executive", "sales rep", "requester", "requested by name"],
  },
  requestRemarks: { label: "Request Remarks", required: false, synonyms: ["request remarks", "general remarks", "overall remarks"] },
};

export type LineColumnKey = "sno" | "series" | "colour" | "code" | "size" | "thickness" | "finish" | "quantity" | "remarks";

/**
 * The lines table, left to right. `auto` columns are filled by the form itself:
 * S.No; the Series and the Colour Code, looked up from the Colour Name picked
 * (the Series can still be picked by hand, for a colour that is not in the list).
 * `required` columns carry a " *" after the heading on the form (the parser
 * ignores it: headings are compared without punctuation).
 */
export const LINE_COLUMNS: readonly { key: LineColumnKey; header: string; width: number; auto?: boolean; required?: boolean }[] = [
  { key: "sno", header: "S.No", width: 7, auto: true },
  { key: "series", header: "Series", width: 15, auto: true },
  { key: "colour", header: "Colour Name", width: 34, required: true },
  { key: "code", header: "Colour Code", width: 12, auto: true },
  { key: "size", header: "Size (inches)", width: 13, required: true },
  { key: "thickness", header: "Thickness", width: 12, required: true },
  { key: "finish", header: "Finish Type", width: 13, required: true },
  { key: "quantity", header: "Quantity (pcs)", width: 12, required: true },
  { key: "remarks", header: "Remarks", width: 32 },
];

/** Empty, validated line rows in a blank form. More can be inserted inside the table (Excel copies the dropdowns). */
export const FORM_LINE_ROWS = 50;

/** The table starts in column B; column A (and the column after the table) is a narrow page margin. */
export const FIRST_COL = 2;
export const LAST_COL = FIRST_COL + LINE_COLUMNS.length - 1;

/**
 * Fixed rows in the generated form (1-based). The table heading must stay
 * within the first 20 rows: that's how far the parser looks for it. The rows
 * down to the heading are frozen on screen, so they are kept compact.
 */
export const FORM = {
  /** Title, with the document box (version, colour list date, send to) on the right. */
  title: 2,
  /** The line under the title (rows 2–3 hold the title itself). */
  subtitle: 4,
  detailsHeading: 6,
  /** The four request details side by side: labels, their boxes on the next row, a hint below. */
  detailLabels: 7,
  detailInputs: 8,
  detailHints: 9,
  remarksLabel: 7,
  remarksInput: 8,
  linesHeading: 11,
  /** One short note on how to fill a line and what the red and amber boxes mean. */
  note: 12,
  /** Above each heading: how the column is filled (Select ▼, Auto, Number…). */
  guide: 13,
  header: 14,
  firstLine: 15,
} as const;

/** Columns each request detail spans (label and box): side by side, like the web form. */
export const DETAIL_SPANS: Record<DetailField, readonly [from: number, to: number]> = {
  requestDate: [FIRST_COL, FIRST_COL + 1], // B:C
  customerName: [FIRST_COL + 2, FIRST_COL + 3], // D:E
  salesperson: [FIRST_COL + 4, FIRST_COL + 5], // F:G
  requestRemarks: [FIRST_COL + 6, LAST_COL], // H:J
};

export const colOf = (key: LineColumnKey) => FIRST_COL + LINE_COLUMNS.findIndex((c) => c.key === key);
export const headerOf = (key: LineColumnKey) => LINE_COLUMNS.find((c) => c.key === key)!.header;
/** The heading as the parser compares it. */
export const headerKey = (key: LineColumnKey) => normKey(headerOf(key));

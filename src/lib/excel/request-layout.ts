// The ONE definition of the Sampling Request Form layout. The Excel template
// (request-template.ts) is built from it and the upload parser
// (request-parser.ts) reads with it, so the form salespersons fill and the
// format the ERP imports can't drift apart.
//
//   Request Form sheet
//     A. Request details: label cells with the value in the cell to their right,
//        entered once for the whole request
//     B. Lines: a table, one row per colour + specification

import { normKey } from "@/lib/domain/normalize";

export const REQUEST_SHEET_NAME = "Request Form";
export const TEMPLATE_MARKER = "SAMPLING_REQUEST_FORM_V2";

export type DetailField = "requestDate" | "customerName" | "salesperson" | "requestRemarks";

/** Request details at the top of the form. `synonyms` are the label texts the parser accepts (normalised). */
export const DETAIL_FIELDS: Record<DetailField, { label: string; required: boolean; synonyms: string[] }> = {
  requestDate: { label: "Request Date", required: true, synonyms: ["request date", "date of request", "requested on", "date"] },
  customerName: { label: "Customer Name", required: true, synonyms: ["customer name", "customer", "client name", "client", "party name"] },
  salesperson: {
    label: "Salesperson",
    required: true,
    synonyms: ["salesperson", "sales person", "salesman", "sales executive", "sales rep", "requested by"],
  },
  requestRemarks: { label: "Request Remarks", required: false, synonyms: ["request remarks", "general remarks", "overall remarks"] },
};

export type LineColumnKey = "sno" | "series" | "colour" | "size" | "thickness" | "finish" | "quantity" | "remarks";

/** The lines table, left to right. */
export const LINE_COLUMNS: readonly { key: LineColumnKey; header: string; width: number }[] = [
  { key: "sno", header: "S.No", width: 6 },
  { key: "series", header: "Series", width: 18 },
  { key: "colour", header: "Colour Name", width: 42 },
  { key: "size", header: "Size (inches)", width: 13 },
  { key: "thickness", header: "Thickness", width: 12 },
  { key: "finish", header: "Finish Type", width: 13 },
  { key: "quantity", header: "Quantity (pcs)", width: 12 },
  { key: "remarks", header: "Remarks", width: 38 },
];

/** Empty, validated line rows in a blank form (the ERP's limit for one request is also 300 lines). */
export const FORM_LINE_ROWS = 300;

/** Fixed positions in the generated form (1-based rows/columns). */
export const FORM = {
  title: 1,
  subtitle: 2,
  detailsHeading: 4,
  /** Row 5: Request Date (A:B label, C value) · Salesperson (D:E label, F:H value). */
  dateRow: 5,
  /** Row 6: Customer Name (A:B label, C:H value). */
  customerRow: 6,
  /** Row 7: Request Remarks (A:B label, C:H value). */
  remarksRow: 7,
  linesHeading: 9,
  header: 10,
  firstLine: 11,
} as const;

export const colOf = (key: LineColumnKey) => LINE_COLUMNS.findIndex((c) => c.key === key) + 1;
export const headerOf = (key: LineColumnKey) => LINE_COLUMNS.find((c) => c.key === key)!.header;
/** The heading as the parser compares it. */
export const headerKey = (key: LineColumnKey) => normKey(headerOf(key));

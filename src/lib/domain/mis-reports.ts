// The MIS report catalogue: what each analytical report is, its columns and
// its own options. Plain data, so the sidebar, the report screen and the
// Excel / PDF exports all read the same definition. A new report = one entry
// here + one loader in lib/server/mis/reports.ts.

import type { ReportColumn, ReportSort } from "./report-table";

export const REPORT_KEYS = ["colours", "series", "customers", "salespersons", "stock"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export type ReportOption = { key: string; label: string; choices: { value: string; label: string }[] };

export type ReportMeta = {
  key: ReportKey;
  title: string;
  nav: string;
  description: string;
  columns: ReportColumn[];
  defaultSort: ReportSort;
  options?: ReportOption[];
  /** How the figures are counted, shown under the table and in exports. */
  notes: string[];
};

const REQUESTED: ReportColumn = { key: "requested", label: "Requested (pcs)", kind: "qty", total: "sum", width: 11, hint: "Pieces requested on the lines in scope" };
const ISSUED: ReportColumn = { key: "issued", label: "Issued (pcs)", kind: "qty", total: "sum", width: 10, hint: "Pieces issued (dispatched) against those lines" };
const PENDING: ReportColumn = { key: "pending", label: "Pending (pcs)", kind: "qty", total: "sum", width: 10, hint: "Pieces still to issue on open (Pending / Other) requests" };
const FULFIL: ReportColumn = { key: "fulfilment", label: "Fulfilment", kind: "pct", total: { ratio: ["issued", "requested"] }, width: 10, hint: "Issued ÷ requested pieces" };
const SHARE: ReportColumn = { key: "share", label: "Share of demand", kind: "pct", total: "sum", width: 10, hint: "This row's requested pieces ÷ all requested pieces in scope" };
const LINES: ReportColumn = { key: "lines", label: "Colour lines", kind: "int", total: "sum", width: 9, hint: "Request lines (one per colour + specification)" };

const COMMON_NOTES = [
  "Request figures are by request date: what was issued against a request counts with that request.",
  "Pending = pieces still to issue on Pending / Other requests. Pieces left unissued on Completed / Dispatched requests are not pending.",
  "Quantities are pieces. Request counts are counted separately and never added to pieces.",
];

export const MIS_REPORTS: Record<ReportKey, ReportMeta> = {
  colours: {
    key: "colours",
    title: "Colour-wise Analysis",
    nav: "Colour-wise",
    description: "Most and least requested colours, with demand, issue and current stock for each.",
    columns: [
      { key: "rank", label: "Rank", kind: "int", width: 6, hint: "By pieces requested" },
      { key: "series", label: "Series", kind: "text", width: 12 },
      { key: "code", label: "Code", kind: "text", width: 8 },
      { key: "colour", label: "Colour Name", kind: "text", width: 24 },
      { key: "requests", label: "Requests", kind: "int", width: 9, hint: "Requests with at least one line of this colour" },
      { key: "customers", label: "Customers", kind: "int", width: 9 },
      LINES,
      REQUESTED,
      ISSUED,
      PENDING,
      FULFIL,
      SHARE,
      { key: "stock", label: "Current stock (pcs)", kind: "qty", total: "sum", width: 11, hrefKey: "stockHref", hint: "All specifications of the colour, on hand now" },
      { key: "lastDate", label: "Last requested", kind: "date", width: 12 },
    ],
    defaultSort: { key: "requested", dir: "desc" },
    options: [
      {
        key: "show",
        label: "Colours",
        choices: [
          { value: "requested", label: "Requested colours only" },
          { value: "all", label: "Include active colours with no requests" },
        ],
      },
    ],
    notes: [...COMMON_NOTES, "A request with several colours counts once for each of its colours, so the Requests column does not add up to the number of requests."],
  },
  series: {
    key: "series",
    title: "Series-wise Analysis",
    nav: "Series-wise",
    description: "Sample demand across the series, with how many of each series' colours were asked for.",
    columns: [
      { key: "series", label: "Series", kind: "text", width: 14 },
      { key: "colours", label: "Colours in series", kind: "int", width: 10, hint: "Colours in the colour master for this series" },
      { key: "coloursRequested", label: "Colours requested", kind: "int", width: 10 },
      { key: "requests", label: "Requests", kind: "int", width: 9, hint: "Requests with at least one colour of this series" },
      LINES,
      REQUESTED,
      ISSUED,
      PENDING,
      FULFIL,
      SHARE,
      { key: "stock", label: "Current stock (pcs)", kind: "qty", total: "sum", width: 11 },
      { key: "topColour", label: "Most requested colour", kind: "text", width: 24 },
    ],
    defaultSort: { key: "requested", dir: "desc" },
    notes: [...COMMON_NOTES, "A request with colours from several series counts once in each of those series."],
  },
  customers: {
    key: "customers",
    title: "Customer-wise Analysis",
    nav: "Customer-wise",
    description: "Customers generating the most sample demand. Open a customer for their full request history.",
    columns: [
      { key: "rank", label: "Rank", kind: "int", width: 6, hint: "By pieces requested" },
      { key: "customer", label: "Customer", kind: "text", width: 26, hrefKey: "historyHref" },
      { key: "requests", label: "Requests", kind: "int", total: "sum", width: 9 },
      { key: "openRequests", label: "Open requests", kind: "int", total: "sum", width: 9, hint: "Pending / Other" },
      LINES,
      REQUESTED,
      ISSUED,
      PENDING,
      FULFIL,
      SHARE,
      { key: "colours", label: "Colours", kind: "int", width: 8, hint: "Different colours requested" },
      { key: "topColour", label: "Most requested colour", kind: "text", width: 24 },
      { key: "salespersons", label: "Salesperson(s)", kind: "text", width: 22 },
      { key: "firstDate", label: "First request", kind: "date", width: 12 },
      { key: "lastDate", label: "Last request", kind: "date", width: 12 },
    ],
    defaultSort: { key: "requested", dir: "desc" },
    notes: [...COMMON_NOTES, "Customer names are grouped regardless of capitalisation."],
  },
  salespersons: {
    key: "salespersons",
    title: "Salesperson-wise Analysis",
    nav: "Salesperson-wise",
    description: "Each salesperson's request activity, the samples requested and issued, and the customers served.",
    columns: [
      { key: "rank", label: "Rank", kind: "int", width: 6, hint: "By pieces requested" },
      { key: "salesperson", label: "Salesperson", kind: "text", width: 20, hrefKey: "historyHref" },
      { key: "requests", label: "Requests", kind: "int", total: "sum", width: 9 },
      { key: "openRequests", label: "Open", kind: "int", total: "sum", width: 7, hint: "Pending / Other requests" },
      { key: "completedRequests", label: "Completed", kind: "int", total: "sum", width: 9 },
      { key: "dispatchedRequests", label: "Dispatched", kind: "int", total: "sum", width: 9 },
      { key: "customers", label: "Customers", kind: "int", width: 9, hint: "Different customers" },
      LINES,
      REQUESTED,
      ISSUED,
      PENDING,
      FULFIL,
      SHARE,
      { key: "colours", label: "Colours", kind: "int", width: 8, hint: "Different colours requested" },
      { key: "topColour", label: "Most requested colour", kind: "text", width: 24 },
      { key: "lastDate", label: "Last request", kind: "date", width: 12 },
    ],
    defaultSort: { key: "requested", dir: "desc" },
    notes: [...COMMON_NOTES, "Salesperson names are grouped regardless of capitalisation."],
  },
  stock: {
    key: "stock",
    title: "Stock Movement & Shortage Report",
    nav: "Stock Movement & Shortage",
    description: "Stock added, adjusted and issued per colour + specification, current shortages against open requests, and combinations that were short when requested.",
    columns: [
      { key: "series", label: "Series", kind: "text", width: 12 },
      { key: "code", label: "Code", kind: "text", width: 8 },
      { key: "colour", label: "Colour Name", kind: "text", width: 22 },
      { key: "size", label: "Size", kind: "text", width: 8 },
      { key: "thickness", label: "Thickness", kind: "text", width: 9 },
      { key: "finish", label: "Finish", kind: "text", width: 9 },
      { key: "opening", label: "Opening", kind: "qty", total: "sum", width: 9, hint: "Stock at the start of the period (by ledger date)" },
      { key: "added", label: "Added", kind: "qty", total: "sum", width: 8, hint: "Stock additions in the period" },
      { key: "adjusted", label: "Adjusted (net)", kind: "qty", total: "sum", width: 9, hint: "Adjustments in the period: in minus out" },
      { key: "issued", label: "Issued", kind: "qty", total: "sum", width: 8, hint: "Pieces dispatched in the period" },
      { key: "closing", label: "Closing", kind: "qty", total: "sum", width: 9, hint: "Stock at the end of the period (by ledger date)" },
      { key: "stock", label: "In stock now", kind: "qty", total: "sum", width: 9 },
      { key: "openDemand", label: "On open requests", kind: "qty", total: "sum", width: 10, hint: "Pieces still to issue on Pending / Other requests" },
      { key: "shortage", label: "Short now", kind: "qty", total: "sum", width: 9, hint: "On open requests minus in stock now" },
      { key: "linesRequested", label: "Lines requested", kind: "int", total: "sum", width: 9, hint: "Request lines for this combination in the period" },
      { key: "requested", label: "Requested (pcs)", kind: "qty", total: "sum", width: 10 },
      { key: "shortAtRequest", label: "Times short when requested", kind: "int", total: "sum", width: 11, hint: "Lines whose stock of this exact combination was below the requested quantity when recorded" },
      { key: "state", label: "Status", kind: "text", width: 16, badges: { "Short now": "red", "Short when requested": "amber", OK: "gray" } },
    ],
    defaultSort: { key: "shortage", dir: "desc" },
    options: [
      {
        key: "view",
        label: "Show",
        choices: [
          { value: "all", label: "All combinations with activity" },
          { value: "short", label: "Short now" },
          { value: "unavailable", label: "Short when requested" },
          { value: "movement", label: "With stock movement" },
        ],
      },
    ],
    notes: [
      "Movements (opening, added, adjusted, issued, closing) are by ledger date: the stock entry date or the dispatch date.",
      "Opening + Added + Adjusted − Issued = Closing for each combination (without a customer or salesperson filter).",
      "In stock now, On open requests and Short now are current figures; only the series and colour filters apply to them.",
      "Times short when requested uses the stock recorded on each request line when it was entered; lines entered before that was recorded are not counted.",
      "With a customer or salesperson filter, Issued, Lines requested, Requested and Times short count only that customer's or salesperson's requests; stock figures stay company-wide.",
    ],
  },
};

export const isReportKey = (k: string): k is ReportKey => (REPORT_KEYS as readonly string[]).includes(k);

/** The chosen value of a report option (URL value if valid, else the first choice). */
export function optionValue(meta: ReportMeta, key: string, raw: string | null | undefined): string {
  const opt = meta.options?.find((o) => o.key === key);
  if (!opt) return "";
  return opt.choices.some((c) => c.value === raw) ? (raw as string) : opt.choices[0].value;
}

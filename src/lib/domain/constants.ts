// Fixed option lists and labels used across the ERP. Everything that can be
// extended at runtime ("Other" sizes, new colours) lives in the database; these
// are only the standard options and enum labels.

export const STANDARD_SIZES = ["5×10", "8×12", "7×3.5", "10×10"] as const;
export const STANDARD_THICKNESSES = ["20mm", "8mm"] as const;
export const STANDARD_FINISHES = ["Polish", "Leather", "Honed", "Suede"] as const;

export type SpecKindName = "SIZE" | "THICKNESS" | "FINISH";

export const SPEC_KIND_LABEL: Record<SpecKindName, string> = {
  SIZE: "Size (inches)",
  THICKNESS: "Thickness",
  FINISH: "Finish Type",
};

export const REQUEST_STATUSES = ["PENDING", "COMPLETED", "DISPATCHED", "OTHER"] as const;
export type RequestStatusName = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatusName, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  DISPATCHED: "Dispatched",
  OTHER: "Other",
};

export const TRANSPORT_MODES = ["COURIER", "BY_HAND", "CONTAINER", "OTHER"] as const;
export type TransportModeName = (typeof TRANSPORT_MODES)[number];
export const TRANSPORT_MODE_LABEL: Record<TransportModeName, string> = {
  COURIER: "Courier",
  BY_HAND: "By Hand",
  CONTAINER: "Container",
  OTHER: "Other",
};

export const STOCK_ENTRY_KIND_LABEL = {
  OPENING: "Opening stock",
  RECEIPT: "Stock addition",
  ADJUSTMENT: "Adjustment",
} as const;

export const STOCK_TXN_LABEL = {
  ADDITION: "Addition",
  DEDUCTION: "Issued / Dispatched",
  ADJUSTMENT_IN: "Adjustment (+)",
  ADJUSTMENT_OUT: "Adjustment (−)",
} as const;

/** Largest quantity accepted on one line — guards against typos like 1000000. */
export const MAX_LINE_QTY = 100_000;
/** Upper bound of rows read from one uploaded sheet. */
export const MAX_UPLOAD_ROWS = 5_000;

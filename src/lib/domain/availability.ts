// Availability of one request line against stock. Pure, so the same rule is
// used by the request table, the request detail page, the upload preview and
// the in-app form, and is covered by unit tests.
//
//   outstanding = requested − already issued
//   available   = current stock balance of the exact combination
//   shortage    = max(0, outstanding − available)

export type AvailabilityState = "ISSUED" | "AVAILABLE" | "PARTIAL" | "UNAVAILABLE";

export type LineAvailability = {
  requested: number;
  issued: number;
  outstanding: number;
  available: number;
  shortage: number;
  /** How many of the outstanding pieces could be issued right now. */
  issuable: number;
  state: AvailabilityState;
};

export function lineAvailability(requested: number, issued: number, onHand: number): LineAvailability {
  const outstanding = Math.max(0, requested - issued);
  const available = Math.max(0, onHand);
  const shortage = Math.max(0, outstanding - available);
  const issuable = Math.min(outstanding, available);
  let state: AvailabilityState;
  if (outstanding === 0) state = "ISSUED";
  else if (available >= outstanding) state = "AVAILABLE";
  else if (available > 0) state = "PARTIAL";
  else state = "UNAVAILABLE";
  return { requested, issued, outstanding, available, shortage, issuable, state };
}

export type RequestAvailabilitySummary = {
  lines: number;
  requested: number;
  issued: number;
  outstanding: number;
  shortage: number;
  counts: Record<AvailabilityState, number>;
  /** Overall: ISSUED when everything is issued, AVAILABLE when all open lines can be met, etc. */
  state: AvailabilityState;
};

export function summariseAvailability(lines: LineAvailability[]): RequestAvailabilitySummary {
  const counts: Record<AvailabilityState, number> = { ISSUED: 0, AVAILABLE: 0, PARTIAL: 0, UNAVAILABLE: 0 };
  let requested = 0, issued = 0, outstanding = 0, shortage = 0;
  for (const l of lines) {
    counts[l.state]++;
    requested += l.requested;
    issued += l.issued;
    outstanding += l.outstanding;
    shortage += l.shortage;
  }
  const open = lines.length - counts.ISSUED;
  let state: AvailabilityState;
  if (open === 0) state = "ISSUED";
  else if (counts.AVAILABLE === open) state = "AVAILABLE";
  else if (counts.UNAVAILABLE === open) state = "UNAVAILABLE";
  else state = "PARTIAL";
  return { lines: lines.length, requested, issued, outstanding, shortage, counts, state };
}

export const AVAILABILITY_LABEL: Record<AvailabilityState, string> = {
  ISSUED: "Issued",
  AVAILABLE: "Fully available",
  PARTIAL: "Partially available",
  UNAVAILABLE: "Not available",
};

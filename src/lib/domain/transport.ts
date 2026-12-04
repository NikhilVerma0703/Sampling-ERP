import { TRANSPORT_MODE_LABEL, type TransportModeName } from "./constants";

export type TransportValue = {
  transportMode: TransportModeName | null;
  trackingNumber: string | null;
  handPersonName: string | null;
  transportOther: string | null;
};

/** "Courier · AWB123", "By Hand · Ravi", custom text for Other, "—" when not set. */
export function transportSummary(v: TransportValue): string {
  if (!v.transportMode) return "—";
  const label = TRANSPORT_MODE_LABEL[v.transportMode];
  if (v.transportMode === "COURIER") return v.trackingNumber ? `${label} · ${v.trackingNumber}` : label;
  if (v.transportMode === "BY_HAND") return v.handPersonName ? `${label} · ${v.handPersonName}` : label;
  if (v.transportMode === "OTHER") return v.transportOther || label;
  return label;
}

/** The tracking number, person or description that goes with the mode, if any. */
export function transportDetail(v: TransportValue): string | null {
  if (v.transportMode === "COURIER") return v.trackingNumber;
  if (v.transportMode === "BY_HAND") return v.handPersonName;
  if (v.transportMode === "OTHER") return v.transportOther;
  return null;
}

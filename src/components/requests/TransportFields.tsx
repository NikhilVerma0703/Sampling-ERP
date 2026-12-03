"use client";

import { TRANSPORT_MODES, TRANSPORT_MODE_LABEL, type TransportModeName } from "@/lib/domain/constants";
import { Field } from "@/components/ui/basics";
import { transportSummary, type TransportValue } from "@/lib/domain/transport";

export { transportSummary, type TransportValue };

/**
 * Mode of Transport with its dependent field:
 * Courier → Tracking Number, By Hand → Person Name, Other → custom method,
 * Container → no extra field yet (to be defined later).
 */
export function TransportFields({
  value,
  onChange,
  errors,
  compact,
}: {
  value: TransportValue;
  onChange: (v: TransportValue) => void;
  errors?: Partial<Record<keyof TransportValue, string>>;
  compact?: boolean;
}) {
  const set = (patch: Partial<TransportValue>) => onChange({ ...value, ...patch });
  return (
    <div className={compact ? "grid gap-3 sm:grid-cols-2" : "grid gap-4 md:grid-cols-2"}>
      <Field label="Mode of Transport" error={errors?.transportMode}>
        <select className="input" value={value.transportMode ?? ""} onChange={(e) => set({ transportMode: (e.target.value || null) as TransportModeName | null })}>
          <option value="">Not set</option>
          {TRANSPORT_MODES.map((m) => (
            <option key={m} value={m}>
              {TRANSPORT_MODE_LABEL[m]}
            </option>
          ))}
        </select>
      </Field>
      {value.transportMode === "COURIER" && (
        <Field label="Tracking Number" error={errors?.trackingNumber}>
          <input className="input" value={value.trackingNumber ?? ""} onChange={(e) => set({ trackingNumber: e.target.value })} placeholder="Courier tracking / AWB no." />
        </Field>
      )}
      {value.transportMode === "BY_HAND" && (
        <Field label="Person Name" error={errors?.handPersonName}>
          <input className="input" value={value.handPersonName ?? ""} onChange={(e) => set({ handPersonName: e.target.value })} placeholder="Who carried the samples" />
        </Field>
      )}
      {value.transportMode === "OTHER" && (
        <Field label="Transport method" required error={errors?.transportOther}>
          <input className="input" value={value.transportOther ?? ""} onChange={(e) => set({ transportOther: e.target.value })} placeholder="Describe the method" />
        </Field>
      )}
      {value.transportMode === "CONTAINER" && <div className="self-end pb-2 text-xs text-gray-400">Container details will be added in a later phase.</div>}
    </div>
  );
}

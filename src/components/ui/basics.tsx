import Link from "next/link";
import type { AvailabilityState } from "@/lib/domain/availability";
import { AVAILABILITY_LABEL } from "@/lib/domain/availability";
import { statusLabel, type RequestStatusName } from "@/lib/domain/constants";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: { href: string; label: string }[];
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 pl-12 lg:pl-0">
      <div className="min-w-0">
        {breadcrumb && (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-gray-500">
            {breadcrumb.map((b, i) => (
              <span key={b.href} className="flex items-center gap-1.5">
                {i > 0 && <span>/</span>}
                <Link href={b.href} className="hover:text-brand">
                  {b.label}
                </Link>
              </span>
            ))}
          </div>
        )}
        <h1 className="text-xl font-semibold tracking-tight text-gray-900 md:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-gray-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  gray: "bg-gray-100 text-gray-700 ring-gray-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  brand: "bg-brand-50 text-brand-700 ring-brand-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "gray", children, className, title }: { tone?: Tone; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", TONES[tone], className)}>
      {children}
    </span>
  );
}

export const AVAILABILITY_TONE: Record<AvailabilityState, Tone> = {
  AVAILABLE: "green",
  PARTIAL: "amber",
  UNAVAILABLE: "red",
  ISSUED: "blue",
};

export function AvailabilityBadge({ state, className }: { state: AvailabilityState; className?: string }) {
  const dot = { AVAILABLE: "bg-emerald-500", PARTIAL: "bg-amber-500", UNAVAILABLE: "bg-red-500", ISSUED: "bg-sky-500" }[state];
  return (
    <Badge tone={AVAILABILITY_TONE[state]} className={className}>
      <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
      {AVAILABILITY_LABEL[state]}
    </Badge>
  );
}

export const STATUS_TONE: Record<RequestStatusName, Tone> = { PENDING: "amber", COMPLETED: "green", DISPATCHED: "blue", OTHER: "violet" };

/** Live Status; a request whose status hasn't been set yet shows an empty "Not set" outline. */
export function StatusBadge({ status, other, className }: { status: RequestStatusName | null; other?: string | null; className?: string }) {
  if (!status) return <span className="inline-flex items-center rounded-md border border-dashed border-gray-300 px-1.5 py-0.5 text-xs text-gray-400">Not set</span>;
  const label = statusLabel(status, other);
  // A long custom ("Other") status is cut with an ellipsis when className caps the width; the full text is on hover.
  return (
    <Badge tone={STATUS_TONE[status]} className={className} title={label}>
      <span className="truncate">{label}</span>
    </Badge>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "brand",
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "brand" | "amber" | "red" | "green" | "blue";
  href?: string;
}) {
  const iconTone = {
    brand: "bg-brand-50 text-brand-600",
    amber: "bg-amber-50 text-amber-600",
    red: "bg-red-50 text-red-600",
    green: "bg-emerald-50 text-emerald-600",
    blue: "bg-sky-50 text-sky-600",
  }[tone];
  const body = (
    <div className="card flex items-start justify-between gap-3 p-4 transition hover:shadow-md">
      <div className="min-w-0">
        <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
        <div className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900">{value}</div>
        {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
      </div>
      {icon && <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg", iconTone)}>{icon}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-gray-100 text-gray-400">{icon}</div>}
      <div className="text-sm font-semibold text-gray-800">{title}</div>
      {description && <div className="mt-1 max-w-md text-sm text-gray-500">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, bodyClassName }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("card", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-gray-900">{title}</h2>}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Field({ label, error, hint, children, required, className }: { label: string; error?: string; hint?: string; children: React.ReactNode; required?: boolean; className?: string }) {
  return (
    <div className={className}>
      <label className="label">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {children}
      {error ? <p className="field-error">{error}</p> : hint ? <p className="mt-1 text-xs text-gray-400">{hint}</p> : null}
    </div>
  );
}

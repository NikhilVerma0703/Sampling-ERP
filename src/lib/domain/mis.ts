// Pure rules for Sampling MIS & Reports: the period presets, the common
// filters, trend buckets and the ratios. No database here, so every rule is
// unit-tested and the screens, Excel and PDF all compute the same way.
//
// Conventions (shown to the user on the screens):
// - Request figures are by REQUEST DATE: a request belongs to the day it was
//   requested, and what was issued against it counts with it. That keeps
//   Requested, Issued, Pending and the fulfilment rate about the same set of
//   requests, consistent with Request Management.
// - Stock movements are by their ledger date (stock entry / dispatch date).
// - Quantities are pieces; request counts are counted separately, never added
//   to quantities.

import { addDays, addMonths, addWeeks, endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, startOfMonth, startOfQuarter, startOfWeek, startOfYear, subDays, subMonths } from "date-fns";
import { cleanText } from "./normalize";
import { parseDateInput } from "./dates";

export const PERIODS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "this_week", label: "This Week" },
  { key: "this_month", label: "This Month" },
  { key: "last_month", label: "Last Month" },
  { key: "this_quarter", label: "This Quarter" },
  { key: "this_year", label: "This Year" },
  { key: "all", label: "All Time" },
  { key: "custom", label: "Custom Date Range" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];
export const DEFAULT_PERIOD: PeriodKey = "this_month";
export const PERIOD_LABEL = Object.fromEntries(PERIODS.map((p) => [p.key, p.label])) as Record<PeriodKey, string>;

export type Granularity = "day" | "week" | "month";
export const GRANULARITY_LABEL: Record<Granularity, string> = { day: "Daily", week: "Weekly", month: "Monthly" };

/** The filters shared by the MIS dashboard, charts, reports and exports. */
export type MisFilters = {
  period: PeriodKey;
  /** Resolved inclusive range, ISO dates; null = open-ended. */
  from: string | null;
  to: string | null;
  salesperson?: string;
  customer?: string;
  seriesId?: string;
  colourId?: string;
};

/** The URL keys of the common filters (report-specific options use other keys). */
export const MIS_FILTER_KEYS = ["period", "from", "to", "salesperson", "customer", "series", "colour"] as const;

// Calendar maths on plain days: ISO strings are read as local dates only to
// use date-fns, and written back as ISO, so no time zone can shift a day.
const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toIso = (d: Date) => format(d, "yyyy-MM-dd");
const WEEK = { weekStartsOn: 1 as const }; // weeks run Monday–Sunday

/** Inclusive date range of a preset, relative to "today" (India time, from the caller). */
export function periodRange(period: PeriodKey, today: string, custom?: { from?: string | null; to?: string | null }): { from: string | null; to: string | null } {
  const t = toDate(today);
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = toIso(subDays(t, 1));
      return { from: y, to: y };
    }
    case "this_week":
      return { from: toIso(startOfWeek(t, WEEK)), to: toIso(endOfWeek(t, WEEK)) };
    case "this_month":
      return { from: toIso(startOfMonth(t)), to: toIso(endOfMonth(t)) };
    case "last_month": {
      const lm = subMonths(t, 1);
      return { from: toIso(startOfMonth(lm)), to: toIso(endOfMonth(lm)) };
    }
    case "this_quarter":
      return { from: toIso(startOfQuarter(t)), to: toIso(endOfQuarter(t)) };
    case "this_year":
      return { from: toIso(startOfYear(t)), to: toIso(endOfYear(t)) };
    case "all":
      return { from: null, to: null };
    case "custom": {
      let from = custom?.from ?? null;
      let to = custom?.to ?? null;
      if (from && to && from > to) [from, to] = [to, from];
      return { from, to };
    }
  }
}

/** Reads the common filters from the URL (untrusted). Unknown values fall back safely. */
export function parseMisFilters(get: (k: string) => string | undefined | null, today: string): MisFilters {
  const raw = get("period");
  const period: PeriodKey = PERIODS.some((p) => p.key === raw) ? (raw as PeriodKey) : DEFAULT_PERIOD;
  const date = (k: string) => parseDateInput(get(k) ?? "") ?? null;
  const text = (k: string, max: number) => cleanText(get(k) ?? "").slice(0, max) || undefined;
  const id = (k: string) => {
    const v = (get(k) ?? "").trim();
    return /^[a-z0-9]{8,40}$/i.test(v) ? v : undefined;
  };
  const range = periodRange(period, today, { from: date("from"), to: date("to") });
  return {
    period,
    ...range,
    salesperson: text("salesperson", 120),
    customer: text("customer", 200),
    seriesId: id("series"),
    colourId: id("colour"),
  };
}

/** The common filters as a query string (to carry them between MIS pages and into exports). */
export function misQuery(f: MisFilters): URLSearchParams {
  const q = new URLSearchParams();
  if (f.period !== DEFAULT_PERIOD) q.set("period", f.period);
  if (f.period === "custom") {
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
  }
  if (f.salesperson) q.set("salesperson", f.salesperson);
  if (f.customer) q.set("customer", f.customer);
  if (f.seriesId) q.set("series", f.seriesId);
  if (f.colourId) q.set("colour", f.colourId);
  return q;
}

const dayLabel = (iso: string) => format(toDate(iso), "dd MMM yyyy");

/** "This Month (01 Dec 2026 – 31 Dec 2026)", "All Time", "From 01 Dec 2026". */
export function describePeriod(f: Pick<MisFilters, "period" | "from" | "to">): string {
  const range = f.from && f.to ? (f.from === f.to ? dayLabel(f.from) : `${dayLabel(f.from)} – ${dayLabel(f.to)}`) : f.from ? `from ${dayLabel(f.from)}` : f.to ? `up to ${dayLabel(f.to)}` : "";
  if (f.period === "all" || (f.period === "custom" && !range)) return "All Time";
  if (f.period === "custom") return range.charAt(0).toUpperCase() + range.slice(1);
  return `${PERIOD_LABEL[f.period]} (${range})`;
}

/** One readable line per applied filter, for screens, Excel and PDF. */
export function describeFilters(f: MisFilters, names: { series?: string | null; colour?: string | null }): string[] {
  const out = [`Period: ${describePeriod(f)}`];
  if (f.salesperson) out.push(`Requested By: ${f.salesperson}`);
  if (f.customer) out.push(`Customer: ${f.customer}`);
  if (f.seriesId) out.push(`Series: ${names.series ?? "(unknown series)"}`);
  if (f.colourId) out.push(`Colour: ${names.colour ?? "(unknown colour)"}`);
  return out;
}

/** Sensible trend granularity for a range length. */
export function autoGranularity(from: string, to: string): Granularity {
  const days = Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000) + 1;
  if (days <= 45) return "day";
  if (days <= 210) return "week";
  return "month";
}

/** Start of the bucket a day falls in (weeks start Monday, like PostgreSQL date_trunc). */
export function bucketStart(iso: string, g: Granularity): string {
  if (g === "day") return iso;
  const d = toDate(iso);
  return toIso(g === "week" ? startOfWeek(d, WEEK) : startOfMonth(d));
}

export const MAX_BUCKETS = 400;

/** Every bucket from `from` to `to`, so days/weeks/months with no requests show as zero. */
export function bucketsBetween(from: string, to: string, g: Granularity): string[] {
  const out: string[] = [];
  let d = toDate(bucketStart(from, g));
  const end = toDate(to);
  const step = g === "day" ? (x: Date) => addDays(x, 1) : g === "week" ? (x: Date) => addWeeks(x, 1) : (x: Date) => addMonths(x, 1);
  while (d <= end && out.length < MAX_BUCKETS) {
    out.push(toIso(d));
    d = step(d);
  }
  return out;
}

/** Short axis label and full tooltip label of a bucket. */
export function bucketLabels(start: string, g: Granularity): { short: string; long: string } {
  const d = toDate(start);
  if (g === "day") return { short: format(d, "dd MMM"), long: format(d, "EEE, dd MMM yyyy") };
  if (g === "week") return { short: format(d, "dd MMM"), long: `Week of ${format(d, "dd MMM yyyy")} (Mon–Sun)` };
  return { short: format(d, "MMM yy"), long: format(d, "MMMM yyyy") };
}

/** Issued ÷ requested, as a percentage with one decimal; null when nothing was requested. */
export function fulfilmentRate(requested: number, issued: number): number | null {
  if (!requested) return null;
  return Math.round((issued / requested) * 1000) / 10;
}

/** Part ÷ whole as a percentage with one decimal (0 when the whole is 0). */
export function sharePct(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export function formatPct(v: number | null | undefined): string {
  return v == null ? "—" : `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
}

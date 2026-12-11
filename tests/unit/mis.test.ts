import { describe, expect, it } from "vitest";
import { autoGranularity, bucketStart, bucketsBetween, describeFilters, fulfilmentRate, misQuery, parseMisFilters, periodRange } from "@/lib/domain/mis";
import { applyTableQuery, parseSort, totalsOf, type ReportColumn } from "@/lib/domain/report-table";

const TODAY = "2026-12-04"; // a Friday

describe("period presets", () => {
  it("resolve to inclusive calendar ranges", () => {
    expect(periodRange("today", TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(periodRange("yesterday", TODAY)).toEqual({ from: "2026-12-03", to: "2026-12-03" });
    expect(periodRange("this_week", TODAY)).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // Monday–Sunday
    expect(periodRange("this_month", TODAY)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("last_month", TODAY)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodRange("this_quarter", TODAY)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange("this_year", TODAY)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(periodRange("all", TODAY)).toEqual({ from: null, to: null });
  });

  it("handle year and month boundaries", () => {
    expect(periodRange("last_month", "2027-01-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("last_month", "2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("this_quarter", "2027-03-31")).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(periodRange("this_week", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // Sunday stays in its week
  });

  it("custom range: either end optional, reversed dates swapped", () => {
    expect(periodRange("custom", TODAY, { from: "2026-12-10", to: "2026-11-01" })).toEqual({ from: "2026-11-01", to: "2026-12-10" });
    expect(periodRange("custom", TODAY, { from: "2026-11-01" })).toEqual({ from: "2026-11-01", to: null });
  });
});

describe("reading filters from the URL", () => {
  const read = (q: Record<string, string>) => parseMisFilters((k) => q[k], TODAY);

  it("defaults to this month and ignores junk", () => {
    expect(read({})).toMatchObject({ period: "this_month", from: "2026-12-01", to: "2026-12-31" });
    expect(read({ period: "forever", series: "x'; drop table", colour: "<script>" })).toMatchObject({ period: "this_month", seriesId: undefined, colourId: undefined });
  });

  it("custom dates accept the formats used elsewhere", () => {
    expect(read({ period: "custom", from: "01-11-2026", to: "2026-11-30" })).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("cleans names and round-trips through the query string", () => {
    const f = read({ period: "last_month", salesperson: "  Ravi   Kumar ", customer: "Acme", series: "ckabc12345", colour: "ckxyz98765" });
    expect(f.salesperson).toBe("Ravi Kumar");
    expect(read(Object.fromEntries(misQuery(f)))).toEqual(f);
    expect(describeFilters(f, { series: "Aurora", colour: "Brilliant White | Aurora | 1003" })).toEqual([
      "Period: Last Month (01 Nov 2026 – 30 Nov 2026)",
      "Requested By: Ravi Kumar",
      "Customer: Acme",
      "Series: Aurora",
      "Colour: Brilliant White | Aurora | 1003",
    ]);
  });
});

describe("trend buckets", () => {
  it("weeks start on Monday and months on the 1st", () => {
    expect(bucketStart("2026-12-06", "week")).toBe("2026-11-30");
    expect(bucketStart("2026-12-04", "month")).toBe("2026-12-01");
  });

  it("cover the whole range, including empty days", () => {
    expect(bucketsBetween("2026-12-01", "2026-12-04", "day")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    expect(bucketsBetween("2026-11-10", "2026-12-04", "week")).toEqual(["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(bucketsBetween("2026-10-15", "2026-12-04", "month")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });

  it("pick a readable granularity for the range", () => {
    expect(autoGranularity("2026-12-01", "2026-12-31")).toBe("day");
    expect(autoGranularity("2026-10-01", "2026-12-31")).toBe("week");
    expect(autoGranularity("2026-01-01", "2026-12-31")).toBe("month");
  });
});

describe("rates", () => {
  it("fulfilment = issued ÷ requested, none when nothing was requested", () => {
    expect(fulfilmentRate(654, 83)).toBe(12.7);
    expect(fulfilmentRate(10, 10)).toBe(100);
    expect(fulfilmentRate(0, 0)).toBeNull();
  });
});

describe("report tables", () => {
  const cols: ReportColumn[] = [
    { key: "name", label: "Name", kind: "text" },
    { key: "code", label: "Code", kind: "text" },
    { key: "requested", label: "Requested", kind: "qty", total: "sum" },
    { key: "issued", label: "Issued", kind: "qty", total: "sum" },
    { key: "fulfilment", label: "Fulfilment", kind: "pct", total: { ratio: ["issued", "requested"] } },
    { key: "share", label: "Share", kind: "pct", total: "sum" },
    { key: "last", label: "Last", kind: "date" },
  ];
  const rows = [
    { name: "Brilliant White", code: "1003", requested: 90, issued: 90, fulfilment: 100, share: (90 / 100) * 100, last: "2026-12-01" },
    { name: "Echo White", code: "1010", requested: 9, issued: 0, fulfilment: 0, share: 9, last: null },
    { name: "arva white", code: "1009", requested: 1, issued: 1, fulfilment: 100, share: 1, last: "2026-11-02" },
  ];

  it("searches text columns case-insensitively", () => {
    expect(applyTableQuery(rows, cols, "WHITE", null)).toHaveLength(3);
    expect(applyTableQuery(rows, cols, "echo", null).map((r) => r.name)).toEqual(["Echo White"]);
  });

  it("sorts numbers numerically, text naturally, empty values last", () => {
    expect(applyTableQuery(rows, cols, "", { key: "requested", dir: "asc" }).map((r) => r.requested)).toEqual([1, 9, 90]);
    expect(applyTableQuery(rows, cols, "", { key: "code", dir: "asc" }).map((r) => r.code)).toEqual(["1003", "1009", "1010"]);
    expect(applyTableQuery(rows, cols, "", { key: "name", dir: "asc" }).map((r) => r.name)).toEqual(["arva white", "Brilliant White", "Echo White"]);
    expect(applyTableQuery(rows, cols, "", { key: "last", dir: "desc" }).map((r) => r.last)).toEqual(["2026-12-01", "2026-11-02", null]);
  });

  it("totals recompute ratios from the sums, never average percentages", () => {
    const t = totalsOf(rows, cols)!;
    expect(t).toMatchObject({ requested: 100, issued: 91, fulfilment: 91, share: 100 });
    // Average of the three rates would be 66.7% — wrong.
    expect(totalsOf(rows.slice(1), cols)).toMatchObject({ requested: 10, issued: 1, fulfilment: 10 });
  });

  it("only known columns can be sorted", () => {
    expect(parseSort(cols, "nope", "asc", { key: "requested", dir: "desc" })).toEqual({ key: "requested", dir: "desc" });
    expect(parseSort(cols, "issued", "asc", { key: "requested", dir: "desc" })).toEqual({ key: "issued", dir: "asc" });
  });
});

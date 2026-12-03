import { describe, expect, it } from "vitest";
import { lineAvailability, summariseAvailability } from "@/lib/domain/availability";
import { ColourMatcher, aliasKeys, colourLabel, type ColourRef } from "@/lib/domain/colours";
import { parseDateInput } from "@/lib/domain/dates";
import { normaliseFinish, normaliseSize, normaliseThickness, parseQuantity } from "@/lib/domain/normalize";
import { validateRequestRows, type RowInput, type SpecRef } from "@/lib/domain/request-rows";

const C: ColourRef[] = [
  { id: "c1", name: "Echo White", code: "1001", seriesName: "Aurora" },
  { id: "c2", name: "Lagoon / Cielo", code: "2002", seriesName: "Luminara" },
  { id: "c3", name: "Super White", code: null, seriesName: "Aurora" },
  { id: "c4", name: "Stella", code: "4002", seriesName: "Celestia" },
  { id: "c5", name: "Stella", code: null, seriesName: "Kosmic" },
  { id: "c6", name: "Paradice City", code: "5072", seriesName: "Kosmic", status: "DISCONTINUED" },
];
const matcher = new ColourMatcher(C);

describe("size / thickness / finish normalisation", () => {
  it("treats spelling variants of a size as one", () => {
    for (const s of ["5x10", "5 X 10", "5×10", '5*10"', "5 by 10 inch", "5x10.0"]) {
      expect(normaliseSize(s)).toEqual({ ok: true, spec: { value: "5×10", key: "5x10" } });
    }
  });
  it("maps a reversed STANDARD size to the standard, keeps other sizes as written", () => {
    expect(normaliseSize("10x5")).toMatchObject({ spec: { key: "5x10" } });
    expect(normaliseSize("3.5x7")).toMatchObject({ spec: { key: "7x3.5" } });
    expect(normaliseSize("24x12")).toMatchObject({ spec: { key: "24x12" } });
  });
  it("rejects malformed sizes", () => {
    expect(normaliseSize("").ok).toBe(false);
    expect(normaliseSize("5x10x2").ok).toBe(false);
    expect(normaliseSize("big").ok).toBe(false);
    expect(normaliseSize("0x10").ok).toBe(false);
  });
  it("stores thickness in mm; cm is converted", () => {
    expect(normaliseThickness("20mm")).toMatchObject({ spec: { value: "20mm", key: "20" } });
    expect(normaliseThickness("2 cm")).toMatchObject({ spec: { value: "20mm" } });
    expect(normaliseThickness("8")).toMatchObject({ spec: { value: "8mm" } });
    expect(normaliseThickness("2").ok).toBe(false); // 2mm is implausible — must be corrected, not guessed
    expect(normaliseThickness("thick").ok).toBe(false);
  });
  it("maps finish spellings to the standard finish", () => {
    expect(normaliseFinish("polished")).toMatchObject({ spec: { value: "Polish" } });
    expect(normaliseFinish("LEATHERED")).toMatchObject({ spec: { value: "Leather" } });
    expect(normaliseFinish("matt")).toMatchObject({ spec: { value: "Matt", key: "matt" } });
  });
  it("accepts only whole positive quantities", () => {
    expect(parseQuantity("10", 1000)).toEqual({ ok: true, value: 10 });
    expect(parseQuantity(12, 1000)).toEqual({ ok: true, value: 12 });
    expect(parseQuantity("1,000", 5000)).toEqual({ ok: true, value: 1000 });
    for (const bad of ["", "0", "-3", "2.5", "10 pcs", "abc"]) expect(parseQuantity(bad, 1000).ok).toBe(false);
    expect(parseQuantity("5000", 1000).ok).toBe(false);
  });
});

describe("dates", () => {
  it("reads day-first and ISO dates, never guesses US order", () => {
    expect(parseDateInput("03-12-2026")).toBe("2026-12-03");
    expect(parseDateInput("3/12/26")).toBe("2026-12-03");
    expect(parseDateInput("2026-12-03")).toBe("2026-12-03");
    expect(parseDateInput("3 Dec 2026")).toBe("2026-12-03");
    expect(parseDateInput("03-Dec-2026")).toBe("2026-12-03");
    expect(parseDateInput(46359)).toBe("2026-12-03"); // Excel serial
    expect(parseDateInput("31-02-2026")).toBeNull();
    expect(parseDateInput("12/31/2026")).toBeNull();
    expect(parseDateInput("tomorrow")).toBeNull();
  });
});

describe("colour matching (unified Colour Name field)", () => {
  it("matches the dropdown label, a bare code, a name and an alternative name", () => {
    expect(matcher.match("Echo White | Aurora | 1001")).toMatchObject({ ok: true, colour: { id: "c1" } });
    expect(matcher.match("1001")).toMatchObject({ ok: true, colour: { id: "c1" } });
    expect(matcher.match("echo  white")).toMatchObject({ ok: true, colour: { id: "c1" } });
    expect(matcher.match("Cielo")).toMatchObject({ ok: true, colour: { id: "c2" }, how: "alias" });
    expect(matcher.match("Super White | Aurora")).toMatchObject({ ok: true, colour: { id: "c3" } });
  });
  it("refuses an ambiguous name unless the series is given", () => {
    const m = matcher.match("Stella");
    expect(m.ok).toBe(false);
    if (!m.ok) expect(m.reason).toBe("ambiguous");
    expect(matcher.match("Stella | Kosmic")).toMatchObject({ ok: true, colour: { id: "c5" } });
    expect(matcher.match("Stella", { code: "4002" })).toMatchObject({ ok: true, colour: { id: "c4" } });
  });
  it("detects a code that contradicts the name", () => {
    const m = matcher.match("Echo White | Aurora | 2002");
    expect(m.ok).toBe(false);
  });
  it("suggests close spellings for unknown colours", () => {
    const m = matcher.match("Paradise City");
    expect(m.ok).toBe(false);
    if (!m.ok) expect(m.suggestions.map((s) => s.id)).toContain("c6");
  });
  it("builds labels and alias keys", () => {
    expect(colourLabel(C[0])).toBe("Echo White | Aurora | 1001");
    expect(colourLabel(C[2])).toBe("Super White | Aurora");
    expect(aliasKeys("Arya Pearl / Coastal Tide")).toEqual(["arya pearl", "coastal tide"]);
  });
});

describe("availability", () => {
  it("computes requested / available / shortage per line", () => {
    expect(lineAvailability(10, 0, 25)).toMatchObject({ outstanding: 10, shortage: 0, issuable: 10, state: "AVAILABLE" });
    expect(lineAvailability(10, 0, 4)).toMatchObject({ shortage: 6, issuable: 4, state: "PARTIAL" });
    expect(lineAvailability(10, 0, 0)).toMatchObject({ shortage: 10, state: "UNAVAILABLE" });
    expect(lineAvailability(10, 6, 3)).toMatchObject({ outstanding: 4, shortage: 1, state: "PARTIAL" });
    expect(lineAvailability(10, 10, 0)).toMatchObject({ outstanding: 0, shortage: 0, state: "ISSUED" });
  });
  it("summarises a request", () => {
    const s = summariseAvailability([lineAvailability(5, 0, 5), lineAvailability(5, 0, 0), lineAvailability(2, 2, 0)]);
    expect(s).toMatchObject({ lines: 3, requested: 12, issued: 2, outstanding: 10, shortage: 5, state: "PARTIAL" });
  });
});

describe("request row validation", () => {
  const specs: SpecRef[] = [
    { kind: "SIZE", value: "5×10", valueKey: "5x10" },
    { kind: "THICKNESS", value: "20mm", valueKey: "20" },
    { kind: "FINISH", value: "Polish", valueKey: "polish" },
  ];
  const row = (n: number, p: Partial<RowInput> = {}): RowInput => ({
    rowNumber: n,
    requestDate: "2026-12-03",
    customerName: "Acme Kitchens",
    salesperson: "Ravi",
    colourText: "Echo White | Aurora | 1001",
    size: "5x10",
    thickness: "20mm",
    finish: "Polish",
    quantity: "3",
    remarks: "",
    ...p,
  });

  it("groups rows into one request per date + customer + salesperson", () => {
    const r = validateRequestRows(
      [row(5), row(6, { colourText: "1001", size: "8x12" }), row(7, { colourText: "Cielo" }), row(8, { customerName: "Other Co", colourText: "Super White | Aurora" })],
      new Set(),
      { matcher, specs },
    );
    expect(r.summary).toMatchObject({ totalRows: 4, validRows: 4, errorRows: 0, requestCount: 2, colourCount: 3 });
    expect(r.groups[0].rowNumbers).toEqual([5, 6, 7]);
    // A new size is valid but flagged.
    expect(r.rows[1].warnings.some((w) => w.field === "size")).toBe(true);
  });

  it("flags missing fields, bad values and duplicates — nothing is dropped", () => {
    const r = validateRequestRows(
      [row(5), row(6, { colourText: "Echo White", size: "5 X 10" }), row(7, { customerName: "" }), row(8, { quantity: "2.5" }), row(9, { colourText: "Nonexistent" })],
      new Set(),
      { matcher, specs },
    );
    expect(r.rows.map((x) => x.rowNumber)).toEqual([5, 6, 7, 8, 9]);
    expect(r.rows[1].errors[0].message).toMatch(/Duplicate of row 5/);
    expect(r.rows[2].errors.some((e) => e.field === "customerName")).toBe(true);
    expect(r.rows[3].errors.some((e) => e.field === "quantity")).toBe(true);
    expect(r.rows[4].errors.some((e) => e.field === "colour")).toBe(true);
    expect(r.summary.errorRows).toBe(4);
  });

  it("excluded rows are counted separately and don't create requests", () => {
    const r = validateRequestRows([row(5), row(6, { colourText: "Nonexistent" })], new Set([6]), { matcher, specs });
    expect(r.summary).toMatchObject({ excludedRows: 1, errorRows: 0, validRows: 1, requestCount: 1 });
  });

  it("a colour picked while correcting wins over the sheet text", () => {
    const r = validateRequestRows([row(5, { colourText: "Nonexistent", colourId: "c6" })], new Set(), { matcher, specs });
    expect(r.rows[0].values?.colour.id).toBe("c6");
    expect(r.rows[0].warnings.some((w) => /discontinued/.test(w.message))).toBe(true);
  });
});

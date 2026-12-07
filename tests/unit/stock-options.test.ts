import { describe, expect, it } from "vitest";
import { analyseStock, countStates, type StockLine } from "@/lib/domain/stock-options";

const sv = (value: string, key = value.toLowerCase().replace("×", "x").replace("mm", "")) => ({ value, key });
let id = 0;
const line = (colourId: string, size: string, thickness: string, finish: string, quantity: number, openDemand = 0): StockLine => ({
  stockItemId: `s${++id}`,
  colourId,
  size: sv(size),
  thickness: sv(thickness),
  finish: sv(finish),
  quantity,
  openDemand,
});

// Brilliant White (bw) in several specs, plus another colour that must never be suggested.
const stock: StockLine[] = [
  line("bw", "5×10", "20mm", "Polish", 10),
  line("bw", "5×10", "8mm", "Polish", 13),
  line("bw", "10×10", "20mm", "Polish", 20),
  line("bw", "8×12", "20mm", "Polish", 8),
  line("bw", "7×3.5", "8mm", "Polish", 12),
  line("bw", "24×12", "15mm", "Matt", 3), // custom specs are included too
  line("bw", "5×10", "20mm", "Leather", 0), // zero stock is never shown
  line("other", "5×10", "20mm", "Polish", 99),
];
const want = (quantity: number, p: Partial<{ size: string; thickness: string; finish: string; colourId: string; issued: number }> = {}) => ({
  colourId: p.colourId ?? "bw",
  size: sv(p.size ?? "5×10"),
  thickness: sv(p.thickness ?? "20mm"),
  finish: sv(p.finish ?? "Polish"),
  quantity,
  issued: p.issued,
});

describe("stock options for a requested colour line", () => {
  it("partial: exact stock, shortage, and every other stocked spec of the same colour", () => {
    const a = analyseStock(want(15), stock);
    expect(a.state).toBe("PARTIAL");
    expect(a.exact?.quantity).toBe(10);
    expect(a).toMatchObject({ available: 10, shortage: 5, outstanding: 15 });
    expect(a.alternatives.map((o) => `${o.size.value} ${o.thickness.value} ${o.finish.value} ${o.quantity}`)).toEqual([
      "10×10 20mm Polish 20", // one difference, most pieces first
      "5×10 8mm Polish 13",
      "8×12 20mm Polish 8",
      "7×3.5 8mm Polish 12", // two differences
      "24×12 15mm Matt 3", // three differences
    ]);
    expect(a.alternatives.every((o) => o.colourId === "bw")).toBe(true); // never another colour
    expect(a.alternatives.some((o) => o.quantity === 0)).toBe(false);
    expect(a.alternatives[0].differs).toEqual(["size"]);
    expect(a.alternatives[1].differs).toEqual(["thickness"]);
    expect(a.colourTotal).toBe(10 + 13 + 20 + 8 + 12 + 3);
  });

  it("fully available still lists the alternatives", () => {
    const a = analyseStock(want(10), stock);
    expect(a).toMatchObject({ state: "AVAILABLE", shortage: 0 });
    expect(a.alternatives).toHaveLength(5);
  });

  it("exact spec not stocked: not available, alternatives shown", () => {
    const a = analyseStock(want(4, { finish: "Leather" }), stock);
    expect(a).toMatchObject({ state: "UNAVAILABLE", exact: null, available: 0, shortage: 4, colourHasStock: true });
    expect(a.alternatives[0]).toMatchObject({ size: { value: "5×10" }, thickness: { value: "20mm" }, finish: { value: "Polish" }, differs: ["finish"] });
  });

  it("colour with no stock at all", () => {
    const a = analyseStock(want(2, { colourId: "nothing" }), stock);
    expect(a).toMatchObject({ state: "UNAVAILABLE", colourHasStock: false, colourTotal: 0, alternatives: [] });
  });

  it("counts what is still to issue, not the original quantity", () => {
    const a = analyseStock(want(15, { issued: 8 }), stock);
    expect(a).toMatchObject({ outstanding: 7, shortage: 0, state: "AVAILABLE" });
    expect(analyseStock(want(15, { issued: 15 }), stock).state).toBe("ISSUED");
  });

  it("summarises states for the upload header", () => {
    const c = countStates([analyseStock(want(15), stock), analyseStock(want(5), stock), analyseStock(want(1, { colourId: "nothing" }), stock)]);
    expect(c).toMatchObject({ AVAILABLE: 1, PARTIAL: 1, UNAVAILABLE: 1, shortageQty: 6, withAlternatives: 1 });
  });
});

describe("what the In-charge sees for each line", () => {
  it("Available: the exact specification covers it, no alternatives offered", () => {
    expect(analyseStock(want(10), stock)).toMatchObject({ verdict: "AVAILABLE", available: 10, showAlternatives: false });
  });

  it("insufficient exact stock offers the alternatives", () => {
    expect(analyseStock(want(15), stock)).toMatchObject({ verdict: "PARTIAL", available: 10, shortage: 5, showAlternatives: true });
  });

  it("the example: Echo White 5×10 20mm not in stock, 10×10 20mm and 5×10 8mm are", () => {
    const echo = [line("echo", "10×10", "20mm", "Polish", 6), line("echo", "5×10", "8mm", "Polish", 4), line("echo", "5×10", "20mm", "Polish", 0), line("ivory", "5×10", "20mm", "Polish", 50)];
    const a = analyseStock(want(3, { colourId: "echo" }), echo);
    expect(a).toMatchObject({ verdict: "NOT_AVAILABLE", available: 0, showAlternatives: true });
    expect(a.alternatives.map((o) => `${o.size.value} ${o.thickness.value} ${o.quantity}`)).toEqual(["10×10 20mm 6", "5×10 8mm 4"]); // never another colour
  });

  it("No Stock Available: neither the exact specification nor any other of the colour", () => {
    expect(analyseStock(want(2, { colourId: "nothing" }), stock)).toMatchObject({ verdict: "NO_STOCK", showAlternatives: false });
    // The colour's only stock is the exact spec, and it is short: nothing else to offer.
    const only = [line("solo", "5×10", "20mm", "Polish", 1)];
    expect(analyseStock(want(3, { colourId: "solo" }), only)).toMatchObject({ verdict: "PARTIAL", available: 1, showAlternatives: false });
  });

  it("fully issued lines need nothing", () => {
    expect(analyseStock(want(15, { issued: 15 }), stock)).toMatchObject({ verdict: "ISSUED", showAlternatives: false });
  });

  it("counts lines offering alternatives and lines with no stock", () => {
    const c = countStates([analyseStock(want(15), stock), analyseStock(want(4, { finish: "Leather" }), stock), analyseStock(want(1, { colourId: "nothing" }), stock)]);
    expect(c).toMatchObject({ withAlternatives: 2, noStock: 1 });
  });
});

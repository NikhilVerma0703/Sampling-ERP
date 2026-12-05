import { describe, expect, it } from "vitest";
import { catalogueCompare, groupNumber, numberStockGroups, type CatalogueKey } from "@/lib/domain/stock-groups";

// Standard orders as in the database: sizes 5×10, 8×12, 7×3.5, 10×10; 20mm, 8mm; Polish, Leather, Honed, Suede.
const SIZE = { "5×10": 0, "8×12": 1, "7×3.5": 2, "10×10": 3, "6×6": 100 } as Record<string, number>;
const THICK = { "20mm": 0, "8mm": 1 } as Record<string, number>;
const FIN = { Polish: 0, Leather: 1, Honed: 2, Suede: 3 } as Record<string, number>;
const SERIES = { Aurora: 1, Nebula: 2, Kosmic: 3 } as Record<string, number>;

type Row = CatalogueKey & { quantity: number };
const row = (seriesName: string, code: string | null, colourName: string, size: string, thickness: string, finish: string, quantity = 1): Row => ({
  seriesOrder: SERIES[seriesName],
  seriesName,
  code,
  colourName,
  colourId: `${seriesName}-${colourName}`,
  sizeOrder: SIZE[size],
  size,
  thicknessOrder: THICK[thickness],
  thickness,
  finishOrder: FIN[finish],
  finish,
  quantity,
});
const label = (r: Row) => `${r.seriesName} ${r.code ?? "-"} ${r.colourName} ${r.size} ${r.thickness} ${r.finish}`;

describe("stock balance catalogue order", () => {
  it("orders series → colour code → size → thickness → finish, each by its standard order", () => {
    const rows = [
      row("Nebula", "3001", "Alabaster", "5×10", "20mm", "Polish"),
      row("Aurora", "1003", "Brilliant White", "5×10", "20mm", "Polish"),
      row("Aurora", "1001", "Echo White", "8×12", "8mm", "Leather"),
      row("Aurora", "1001", "Echo White", "5×10", "8mm", "Suede"),
      row("Aurora", "1001", "Echo White", "5×10", "20mm", "Honed"),
      row("Aurora", "1001", "Echo White", "5×10", "20mm", "Polish"),
      row("Aurora", "1001", "Echo White", "10×10", "20mm", "Polish"),
      row("Aurora", "1001", "Echo White", "7×3.5", "20mm", "Polish"),
      row("Aurora", "1001", "Echo White", "6×6", "20mm", "Polish"), // a non-standard size comes after the standard ones
      row("Aurora", null, "Aqua", "5×10", "20mm", "Polish"), // a colour without a code comes after coded ones
      row("Aurora", "1010", "Calacatta Gold", "5×10", "20mm", "Polish"),
      row("Aurora", "1002", "Arva White", "5×10", "20mm", "Polish"),
    ];
    expect([...rows].sort(catalogueCompare).map(label)).toEqual([
      "Aurora 1001 Echo White 5×10 20mm Polish",
      "Aurora 1001 Echo White 5×10 20mm Honed",
      "Aurora 1001 Echo White 5×10 8mm Suede",
      "Aurora 1001 Echo White 8×12 8mm Leather",
      "Aurora 1001 Echo White 7×3.5 20mm Polish",
      "Aurora 1001 Echo White 10×10 20mm Polish",
      "Aurora 1001 Echo White 6×6 20mm Polish",
      "Aurora 1002 Arva White 5×10 20mm Polish",
      "Aurora 1003 Brilliant White 5×10 20mm Polish",
      "Aurora 1010 Calacatta Gold 5×10 20mm Polish", // 1010 after 1003: numbers, not text
      "Aurora - Aqua 5×10 20mm Polish",
      "Nebula 3001 Alabaster 5×10 20mm Polish",
    ]);
  });

  it("numbers each level within its parent and totals each series and colour", () => {
    const rows = numberStockGroups([
      row("Aurora", "1001", "Echo White", "5×10", "20mm", "Polish", 27),
      row("Aurora", "1001", "Echo White", "5×10", "8mm", "Suede", 14),
      row("Aurora", "1001", "Echo White", "8×12", "20mm", "Polish", 9),
      row("Aurora", "1003", "Brilliant White", "5×10", "20mm", "Polish", 5),
      row("Nebula", "3001", "Alabaster", "5×10", "20mm", "Polish", 0),
      row("Nebula", "3001", "Alabaster", "8×12", "20mm", "Polish", 3),
    ]);
    expect(rows.map((r) => [groupNumber(r.group, "size"), r.group.seriesStart, r.group.colourStart, r.group.sizeStart])).toEqual([
      ["1.1.1", true, true, true],
      ["1.1.1", false, false, false],
      ["1.1.2", false, false, true],
      ["1.2.1", false, true, true],
      ["2.1.1", true, true, true],
      ["2.1.2", false, false, true],
    ]);
    expect(rows[0].group.series).toEqual({ colours: 2, combinations: 4, pieces: 55 });
    expect(rows[0].group.colour).toEqual({ combinations: 3, pieces: 50 });
    expect(rows[3].group.colour).toEqual({ combinations: 1, pieces: 5 });
    expect(rows[5].group.series).toEqual({ colours: 1, combinations: 2, pieces: 3 });
    expect([groupNumber(rows[3].group, "series"), groupNumber(rows[3].group, "colour")]).toEqual(["1", "1.2"]);
  });

  it("keeps the same size of different colours apart", () => {
    const rows = numberStockGroups([
      row("Aurora", "1001", "Echo White", "5×10", "20mm", "Polish"),
      row("Aurora", "1002", "Arva White", "5×10", "20mm", "Polish"),
    ]);
    expect(rows.map((r) => groupNumber(r.group, "size"))).toEqual(["1.1.1", "1.2.1"]);
    expect(numberStockGroups([])).toEqual([]);
  });
});

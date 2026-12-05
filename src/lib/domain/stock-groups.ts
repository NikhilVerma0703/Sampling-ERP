// Stock Balance in catalogue order: Series → Colour → Size, then every
// thickness / finish of that size. Each level is numbered within its parent
// (series 1, colour 1.1, size 1.1.1), and each series and colour carries its
// totals, so the list reads like the sample room's own register.

/** Natural order, so "2" < "10" and "7×3.5" < "10×10". */
export const naturalCompare = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

export type CatalogueKey = {
  seriesOrder: number;
  seriesName: string;
  code: string | null;
  colourName: string;
  colourId: string;
  sizeOrder: number;
  size: string;
  thicknessOrder: number;
  thickness: string;
  finishOrder: number;
  finish: string;
};

/**
 * Series (their set order, then name) → colour (code; colours without a code
 * after, by name) → size → thickness → finish (standard order, then natural).
 */
export function catalogueCompare(a: CatalogueKey, b: CatalogueKey): number {
  return (
    a.seriesOrder - b.seriesOrder ||
    naturalCompare(a.seriesName, b.seriesName) ||
    Number(a.code === null) - Number(b.code === null) ||
    naturalCompare(a.code ?? "", b.code ?? "") ||
    naturalCompare(a.colourName, b.colourName) ||
    a.colourId.localeCompare(b.colourId) ||
    a.sizeOrder - b.sizeOrder ||
    naturalCompare(a.size, b.size) ||
    a.thicknessOrder - b.thicknessOrder ||
    naturalCompare(a.thickness, b.thickness) ||
    a.finishOrder - b.finishOrder ||
    naturalCompare(a.finish, b.finish)
  );
}

export type StockGroup = {
  seriesNo: number;
  colourNo: number;
  sizeNo: number;
  /** First row of its series / colour / size in the whole list (not just this page). */
  seriesStart: boolean;
  colourStart: boolean;
  sizeStart: boolean;
  series: { colours: number; combinations: number; pieces: number };
  colour: { combinations: number; pieces: number };
};

type Groupable = { seriesName: string; colourId: string; size: string; quantity: number };

/** Numbers rows that are already in catalogue order. Totals cover every row given. */
export function numberStockGroups<T extends Groupable>(rows: T[]): (T & { group: StockGroup })[] {
  const seriesTotals = new Map<string, { colourIds: Set<string>; combinations: number; pieces: number }>();
  const colourTotals = new Map<string, { combinations: number; pieces: number }>();
  for (const r of rows) {
    const s = seriesTotals.get(r.seriesName) ?? { colourIds: new Set<string>(), combinations: 0, pieces: 0 };
    s.colourIds.add(r.colourId);
    s.combinations++;
    s.pieces += r.quantity;
    seriesTotals.set(r.seriesName, s);
    const c = colourTotals.get(r.colourId) ?? { combinations: 0, pieces: 0 };
    c.combinations++;
    c.pieces += r.quantity;
    colourTotals.set(r.colourId, c);
  }

  let seriesNo = 0;
  let colourNo = 0;
  let sizeNo = 0;
  let prev: T | undefined;
  return rows.map((r) => {
    const seriesStart = !prev || prev.seriesName !== r.seriesName;
    const colourStart = seriesStart || prev!.colourId !== r.colourId;
    const sizeStart = colourStart || prev!.size !== r.size;
    if (seriesStart) { seriesNo++; colourNo = 0; }
    if (colourStart) { colourNo++; sizeNo = 0; }
    if (sizeStart) sizeNo++;
    prev = r;
    const s = seriesTotals.get(r.seriesName)!;
    return {
      ...r,
      group: {
        seriesNo,
        colourNo,
        sizeNo,
        seriesStart,
        colourStart,
        sizeStart,
        series: { colours: s.colourIds.size, combinations: s.combinations, pieces: s.pieces },
        colour: colourTotals.get(r.colourId)!,
      },
    };
  });
}

/** "1.2.3": series 1, its colour 2, that colour's size 3. */
export const groupNumber = (g: StockGroup, level: "series" | "colour" | "size") =>
  level === "series" ? `${g.seriesNo}` : level === "colour" ? `${g.seriesNo}.${g.colourNo}` : `${g.seriesNo}.${g.colourNo}.${g.sizeNo}`;

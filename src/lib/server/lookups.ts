// Data the client forms need: colours, series, spec option lists and stock.
import { listColours, listSeries } from "./colours";
import { prisma } from "./db";
import { listSpecOptions } from "./specs";

export async function specLists() {
  const options = await listSpecOptions();
  return {
    sizes: options.filter((o) => o.kind === "SIZE").map((o) => o.value),
    thicknesses: options.filter((o) => o.kind === "THICKNESS").map((o) => o.value),
    finishes: options.filter((o) => o.kind === "FINISH").map((o) => o.value),
  };
}

/** Stock balance by "colourId|sizeKey|thicknessKey|finishKey" — the key the forms compute from typed values. */
export async function stockByKeys(): Promise<Record<string, number>> {
  const items = await prisma.stockItem.findMany({
    select: { colourId: true, quantity: true, size: { select: { valueKey: true } }, thickness: { select: { valueKey: true } }, finish: { select: { valueKey: true } } },
  });
  return Object.fromEntries(items.map((s) => [`${s.colourId}|${s.size.valueKey}|${s.thickness.valueKey}|${s.finish.valueKey}`, s.quantity]));
}

export async function formLookups() {
  const [colours, series, specs, stock] = await Promise.all([listColours(), listSeries(), specLists(), stockByKeys()]);
  return { colours, series, specs, stock };
}

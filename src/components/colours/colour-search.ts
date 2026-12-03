import { normKey } from "@/lib/domain/normalize";

export type PickerColour = { id: string; name: string; code: string | null; seriesName: string; status: "ACTIVE" | "DISCONTINUED" };

/** Matches every typed word against name, code and series ("neb 30" finds Nebula 3001…). */
export function filterColours<T extends PickerColour>(colours: T[], query: string): T[] {
  const words = normKey(query).split(" ").filter(Boolean);
  if (words.length === 0) return colours;
  return colours.filter((c) => {
    const hay = `${normKey(c.name)} ${normKey(c.code)} ${normKey(c.seriesName)}`;
    return words.every((w) => hay.includes(w));
  });
}

export function groupBySeries<T extends PickerColour>(colours: T[]): { series: string; colours: T[] }[] {
  const map = new Map<string, T[]>();
  for (const c of colours) {
    const list = map.get(c.seriesName);
    if (list) list.push(c);
    else map.set(c.seriesName, [c]);
  }
  return Array.from(map.entries()).map(([series, list]) => ({ series, colours: list }));
}

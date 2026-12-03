// Colour labels and matching. A colour is identified by Series + optional Code
// + Name, but users pick it through ONE field. The label format used in the
// Excel dropdown and across the UI is:
//     "Echo White | Aurora | 1001"     (with code)
//     "Super White | Aurora"           (no code)
// The matcher also accepts a bare code ("1001"), a bare name ("Echo White"),
// or one of the alternative names in the master ("Cielo" for "Lagoon / Cielo").

import { cleanText, normKey } from "./normalize";

export type ColourRef = {
  id: string;
  name: string;
  code: string | null;
  seriesName: string;
  status?: "ACTIVE" | "DISCONTINUED";
};

export function colourLabel(c: Pick<ColourRef, "name" | "code" | "seriesName">): string {
  return c.code ? `${c.name} | ${c.seriesName} | ${c.code}` : `${c.name} | ${c.seriesName}`;
}

/** Alternative names inside one master entry: "Arya Pearl / Coastal Tide", "Lagoon (Cielo)". */
export function aliasKeys(name: string): string[] {
  const parts = name
    .split(/\/|\(|\)|\baka\b/i)
    .map((p) => normKey(p))
    .filter((p) => p.length >= 2);
  return Array.from(new Set(parts));
}

export type ColourMatch =
  | { ok: true; colour: ColourRef; how: "label" | "code" | "name" | "alias" }
  | { ok: false; reason: "empty" | "not_found" | "ambiguous"; message: string; suggestions: ColourRef[] };

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export class ColourMatcher {
  private byCode = new Map<string, ColourRef>();
  private byName = new Map<string, ColourRef[]>();
  private byAlias = new Map<string, ColourRef[]>();
  private seriesKeys = new Set<string>();

  constructor(public readonly colours: ColourRef[]) {
    for (const c of colours) {
      if (c.code) this.byCode.set(normKey(c.code), c);
      push(this.byName, normKey(c.name), c);
      for (const a of aliasKeys(c.name)) push(this.byAlias, a, c);
      this.seriesKeys.add(normKey(c.seriesName));
    }
  }

  get(id: string): ColourRef | undefined {
    return this.colours.find((c) => c.id === id);
  }

  hasSeries(name: string): boolean {
    return this.seriesKeys.has(normKey(name));
  }

  /**
   * @param text   what the user wrote in the Colour Name cell
   * @param hints  optional separate Series / Code columns, when a sheet has them
   */
  match(text: string | null | undefined, hints: { series?: string | null; code?: string | null } = {}): ColourMatch {
    const raw = cleanText(text);
    let name = raw;
    let series = cleanText(hints.series);
    let code = cleanText(hints.code);

    if (raw.includes("|")) {
      const parts = raw.split("|").map((p) => cleanText(p));
      name = parts[0] ?? "";
      series = parts[1] || series;
      code = parts[2] || code;
    }
    if (!name && !code) {
      return { ok: false, reason: "empty", message: "Colour Name is required", suggestions: [] };
    }

    const seriesKey = normKey(series);
    const inSeries = (list: ColourRef[] | undefined) =>
      (list ?? []).filter((c) => !seriesKey || normKey(c.seriesName) === seriesKey);

    // 1. A code identifies a colour on its own — but if a name is also given it must agree.
    const codeKey = normKey(code) || (/^\d{3,6}$/.test(name) ? normKey(name) : "");
    if (codeKey) {
      const byCode = this.byCode.get(codeKey);
      if (byCode) {
        const nameKey = normKey(name);
        const nameAgrees =
          !nameKey || nameKey === codeKey || normKey(byCode.name) === nameKey || aliasKeys(byCode.name).includes(nameKey);
        if (nameAgrees && (!seriesKey || normKey(byCode.seriesName) === seriesKey)) {
          return { ok: true, colour: byCode, how: raw.includes("|") ? "label" : "code" };
        }
        if (!nameAgrees) {
          return {
            ok: false,
            reason: "ambiguous",
            message: `Code ${code || name} belongs to "${byCode.name}", not "${name}"`,
            suggestions: [byCode],
          };
        }
      } else if (code && !name) {
        return { ok: false, reason: "not_found", message: `No colour has code ${code}`, suggestions: [] };
      }
    }

    // 2. Exact name, then 3. alternative name — narrowed by series when known.
    const nameKey = normKey(name);
    for (const [how, map] of [["name", this.byName], ["alias", this.byAlias]] as const) {
      const hits = inSeries(map.get(nameKey));
      if (hits.length === 1) return { ok: true, colour: hits[0], how: raw.includes("|") ? "label" : how };
      if (hits.length > 1) {
        return {
          ok: false,
          reason: "ambiguous",
          message: `"${name}" exists in more than one series (${hits.map((h) => h.seriesName).join(", ")}) — pick the right one`,
          suggestions: hits,
        };
      }
    }

    return {
      ok: false,
      reason: "not_found",
      message: series
        ? `Colour "${name}" was not found in series "${series}"`
        : `Colour "${name}" is not in the colour master`,
      suggestions: this.suggest(name),
    };
  }

  /** Closest colours by spelling — shown when a name is not found (e.g. "Paradice City"). */
  suggest(text: string, limit = 3): ColourRef[] {
    const key = normKey(text);
    if (!key) return [];
    return this.colours
      .map((c) => {
        const keys = [normKey(c.name), ...aliasKeys(c.name)];
        const dist = Math.min(...keys.map((k) => (k.includes(key) || key.includes(k) ? 1 : levenshtein(k, key))));
        return { c, dist };
      })
      .filter((x) => x.dist <= Math.max(2, Math.floor(key.length / 3)))
      .sort((a, b) => a.dist - b.dist || a.c.name.localeCompare(b.c.name))
      .slice(0, limit)
      .map((x) => x.c);
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  if (!key) return;
  const list = map.get(key);
  if (list) {
    if (!list.includes(value)) list.push(value);
  } else map.set(key, [value]);
}

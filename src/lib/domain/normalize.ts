// Normalisation of free text into canonical keys. Matching and uniqueness are
// always done on these keys, never on raw text, so "Echo  White", "echo white"
// and "ECHO-WHITE" are the same colour, and "5 X 10\"" is the same size as "5×10".

import { STANDARD_FINISHES, STANDARD_SIZES, type SpecKindName } from "./constants";

/** Lower-case, accents folded, every run of non-alphanumerics → one space. */
export function normKey(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Trims and collapses inner whitespace, keeping the user's capitalisation. */
export function cleanText(text: string | null | undefined): string {
  if (text == null) return "";
  return String(text).replace(/\s+/g, " ").trim();
}

/** "carrara cloud" → "Carrara Cloud"; words already containing capitals are kept. */
export function titleCase(text: string): string {
  return cleanText(text)
    .split(" ")
    .map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function trimNumber(n: number): string {
  // 3.50 → "3.5", 10.0 → "10"
  return String(Number(n.toFixed(3)));
}

export type SpecNormalised = { value: string; key: string };
export type SpecResult = { ok: true; spec: SpecNormalised } | { ok: false; message: string };

const SIZE_SEPARATOR = /\s*(?:x|×|\*|by|X)\s*/;

/**
 * Size in inches, e.g. "5x10", "5 X 10\"", "7×3.50 in".
 * Canonical value uses "×". Owner rule: dimensions are kept in the order
 * written, EXCEPT that a reversed standard size ("10x5") is the standard size
 * ("5×10") — both spellings are used in the company and must share one stock.
 */
export function normaliseSize(raw: string | null | undefined): SpecResult {
  const text = cleanText(raw)
    .toLowerCase()
    .replace(/inches|inch|in\b|"|''|”/g, "")
    .trim();
  if (!text) return { ok: false, message: "Size is required" };
  const parts = text.split(SIZE_SEPARATOR).filter(Boolean);
  if (parts.length !== 2) {
    return { ok: false, message: `Size "${cleanText(raw)}" is not in the form W×H (e.g. 5×10)` };
  }
  const nums = parts.map((p) => Number(p.replace(/,/g, ".")));
  if (nums.some((n) => !Number.isFinite(n) || n <= 0 || n > 200)) {
    return { ok: false, message: `Size "${cleanText(raw)}" has an invalid number` };
  }
  let [a, b] = nums.map(trimNumber);
  const standardKeys = STANDARD_SIZES.map((s) => s.replace("×", "x"));
  if (!standardKeys.includes(`${a}x${b}`) && standardKeys.includes(`${b}x${a}`)) {
    [a, b] = [b, a];
  }
  return { ok: true, spec: { value: `${a}×${b}`, key: `${a}x${b}` } };
}

/** Thickness, stored in mm. "20mm", "20 MM", "2cm", "2 cm", "20" (bare numbers are mm). */
export function normaliseThickness(raw: string | null | undefined): SpecResult {
  const text = cleanText(raw).toLowerCase().replace(/,/g, ".");
  if (!text) return { ok: false, message: "Thickness is required" };
  const m = text.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|millimet(?:er|re)s?|centimet(?:er|re)s?)?$/);
  if (!m) return { ok: false, message: `Thickness "${cleanText(raw)}" is not a number of mm or cm (e.g. 20mm)` };
  let mm = Number(m[1]);
  if (m[2] && m[2].startsWith("c")) mm = mm * 10;
  if (!Number.isFinite(mm) || mm < 3 || mm > 100) {
    return {
      ok: false,
      message: `Thickness "${cleanText(raw)}" looks wrong — write it as e.g. 20mm or 2cm`,
    };
  }
  const v = trimNumber(mm);
  return { ok: true, spec: { value: `${v}mm`, key: v } };
}

const FINISH_ALIASES: Record<string, string> = {
  polish: "Polish",
  polished: "Polish",
  glossy: "Polish",
  gloss: "Polish",
  leather: "Leather",
  leathered: "Leather",
  honed: "Honed",
  hone: "Honed",
  suede: "Suede",
};

/** Finish type; known spellings map to the standard finish, others are title-cased. */
export function normaliseFinish(raw: string | null | undefined): SpecResult {
  const text = cleanText(raw);
  if (!text) return { ok: false, message: "Finish Type is required" };
  const key = normKey(text);
  if (!key) return { ok: false, message: `Finish "${text}" is not valid` };
  if (text.length > 40) return { ok: false, message: "Finish Type is too long (max 40 characters)" };
  const alias = FINISH_ALIASES[key];
  if (alias) return { ok: true, spec: { value: alias, key: normKey(alias) } };
  const standard = STANDARD_FINISHES.find((f) => normKey(f) === key);
  if (standard) return { ok: true, spec: { value: standard, key } };
  return { ok: true, spec: { value: titleCase(text), key } };
}

export function normaliseSpec(kind: SpecKindName, raw: string | null | undefined): SpecResult {
  if (kind === "SIZE") return normaliseSize(raw);
  if (kind === "THICKNESS") return normaliseThickness(raw);
  return normaliseFinish(raw);
}

/** Key that identifies one inventory combination: colour + size + thickness + finish. */
export function comboKey(colourId: string, sizeKey: string, thicknessKey: string, finishKey: string): string {
  return `${colourId}|${sizeKey}|${thicknessKey}|${finishKey}`;
}

/**
 * Parses a whole-number quantity. Accepts 10, "10", "10.0", " 1,000 ".
 * Rejects fractions, zero, negatives and text such as "10 pcs" — a wrong
 * quantity must be corrected by the In-charge, never guessed.
 */
export function parseQuantity(
  raw: unknown,
  max: number,
): { ok: true; value: number } | { ok: false; message: string } {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
    return { ok: false, message: "Quantity is required" };
  }
  let n: number;
  if (typeof raw === "number") n = raw;
  else {
    const t = String(raw).trim().replace(/,(?=\d{3}\b)/g, "");
    if (!/^-?\d+(\.0+)?$/.test(t)) return { ok: false, message: `Quantity "${String(raw).trim()}" is not a whole number` };
    n = Number(t);
  }
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { ok: false, message: `Quantity ${raw} is not a whole number` };
  if (n <= 0) return { ok: false, message: "Quantity must be at least 1" };
  if (n > max) return { ok: false, message: `Quantity ${n} is above the limit of ${max.toLocaleString("en-IN")}` };
  return { ok: true, value: n };
}

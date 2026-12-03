import type { Tx } from "./db";

/**
 * Next document number, e.g. SR-2026-00001. The increment is one atomic SQL
 * statement inside the caller's transaction, so two saves can never get the
 * same number, and a rolled-back save gives its number back.
 */
export async function nextNumber(tx: Tx, prefix: "SR" | "DS" | "SE", year: number): Promise<string> {
  const key = `${prefix}-${year}`;
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO counters (key, value) VALUES (${key}, 1)
    ON CONFLICT (key) DO UPDATE SET value = counters.value + 1
    RETURNING value`;
  return `${key}-${String(rows[0].value).padStart(5, "0")}`;
}

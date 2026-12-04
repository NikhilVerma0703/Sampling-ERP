"use server";

import { z } from "zod";
import type { StockLine } from "@/lib/domain/stock-options";
import { fail, ok, type ActionResult } from "@/lib/server/result";
import { colourStockLines } from "@/lib/server/stock-options";

const input = z.object({
  colourIds: z.array(z.string().min(1).max(40)).max(1000),
  excludeRequestId: z.string().max(40).optional(),
});

/** Live stock of every specification of the given colours (read-only). */
export async function colourStockAction(raw: unknown): Promise<ActionResult<{ lines: StockLine[]; checkedAt: string }>> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid colour list." };
  try {
    const lines = await colourStockLines(parsed.data.colourIds, { excludeRequestId: parsed.data.excludeRequestId });
    return ok({ lines, checkedAt: new Date().toISOString() });
  } catch (e) {
    return fail(e);
  }
}

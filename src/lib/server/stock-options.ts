// Live stock of whole colours (every stocked size / thickness / finish), for
// the stock-options analysis on the upload preview and the request page.

import type { StockLine } from "@/lib/domain/stock-options";
import { prisma, type Tx } from "./db";
import { openDemandMap } from "./inventory";

const MAX_COLOURS = 1000;

/**
 * Every combination with positive stock for the given colours, read from the
 * actual stock balances. `excludeRequestId` leaves that request's own lines
 * out of the "on other open requests" figure.
 */
export async function colourStockLines(colourIds: string[], opts: { excludeRequestId?: string; db?: Tx } = {}): Promise<StockLine[]> {
  const ids = Array.from(new Set(colourIds.filter(Boolean))).slice(0, MAX_COLOURS);
  if (ids.length === 0) return [];
  const db = opts.db ?? prisma;
  const [items, demand] = await Promise.all([
    db.stockItem.findMany({
      where: { colourId: { in: ids }, quantity: { gt: 0 } },
      select: {
        id: true,
        colourId: true,
        sizeId: true,
        thicknessId: true,
        finishId: true,
        quantity: true,
        size: { select: { value: true, valueKey: true } },
        thickness: { select: { value: true, valueKey: true } },
        finish: { select: { value: true, valueKey: true } },
      },
    }),
    openDemandMap(db, opts.excludeRequestId),
  ]);
  return items.map((s) => ({
    stockItemId: s.id,
    colourId: s.colourId,
    size: { value: s.size.value, key: s.size.valueKey },
    thickness: { value: s.thickness.value, key: s.thickness.valueKey },
    finish: { value: s.finish.value, key: s.finish.valueKey },
    quantity: s.quantity,
    openDemand: demand.get(`${s.colourId}|${s.sizeId}|${s.thicknessId}|${s.finishId}`)?.qty ?? 0,
  }));
}

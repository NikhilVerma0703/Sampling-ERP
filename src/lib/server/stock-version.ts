// A cheap fingerprint of the stock balances. Every balance change goes through
// moveStock(), which writes one stock_transactions row, so the row count plus
// the newest row's time changes whenever any balance changes. Pages poll it and
// re-read their stock only when it moves.

import { prisma } from "./db";

export async function stockVersion(): Promise<string> {
  const [r] = await prisma.$queryRaw<{ n: bigint; at: Date | null }[]>`
    SELECT COUNT(*) AS n, MAX(created_at) AS at FROM stock_transactions
  `;
  return `${r?.n ?? 0}:${r?.at ? r.at.getTime() : 0}`;
}

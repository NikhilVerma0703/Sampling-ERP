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

/**
 * The same for All Requests: also moves when a request is added (Excel upload
 * or manual entry), edited or deleted, here or on another computer, so a new
 * request shows up at the top of an open list without a reload.
 */
export async function requestsVersion(): Promise<string> {
  const [stock, [r]] = await Promise.all([
    stockVersion(),
    prisma.$queryRaw<{ n: bigint; at: Date | null; items: bigint; logged: Date | null }[]>`
      SELECT (SELECT COUNT(*) FROM sample_requests) AS n,
             (SELECT MAX(updated_at) FROM sample_requests) AS at,
             (SELECT COUNT(*) FROM request_items) AS items,
             (SELECT MAX(created_at) FROM audit_logs) AS logged
    `,
  ]);
  const t = (d: Date | null | undefined) => (d ? d.getTime() : 0);
  return `${stock}|${r?.n ?? 0}:${t(r?.at)}:${r?.items ?? 0}:${t(r?.logged)}`;
}

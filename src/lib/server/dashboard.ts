import { subDays } from "date-fns";
import { lineAvailability } from "@/lib/domain/availability";
import { prisma } from "./db";
import { comboOf, stockFor } from "./requests";

/** Everything the dashboard shows, computed live from the database. */
export async function getDashboard() {
  const since = subDays(new Date(), 56);
  const [byStatus, openItems, stockAgg, stockLines, zeroLines, lowLines, recentUploads, recentTxns, perWeek] = await Promise.all([
    prisma.sampleRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.requestItem.findMany({
      where: { request: { status: { in: ["PENDING", "OTHER"] } } },
      select: { colourId: true, sizeId: true, thicknessId: true, finishId: true, quantity: true, issuedQty: true, requestId: true },
    }),
    prisma.stockItem.aggregate({ _sum: { quantity: true } }),
    prisma.stockItem.count(),
    prisma.stockItem.count({ where: { quantity: 0 } }),
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM stock_items WHERE reorder_level IS NOT NULL AND quantity <= reorder_level`,
    prisma.requestUpload.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, fileName: true, createdAt: true, requestCount: true, importedRows: true } }),
    prisma.stockTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { stockItem: { include: { colour: true, size: true, thickness: true, finish: true } }, request: { select: { requestNo: true } } },
    }),
    prisma.$queryRaw<{ week: Date; requests: bigint }[]>`
      SELECT date_trunc('week', request_date)::date AS week, COUNT(*) AS requests
      FROM sample_requests WHERE request_date >= ${since}
      GROUP BY 1 ORDER BY 1`,
  ]);

  const stock = await stockFor(openItems);
  let available = 0, partial = 0, unavailable = 0, shortageQty = 0, outstandingQty = 0;
  // Open demand per combination, to find the colours most short against open requests.
  const demand = new Map<string, number>();
  for (const i of openItems) {
    const a = lineAvailability(i.quantity, i.issuedQty, stock.get(comboOf(i))?.quantity ?? 0);
    if (a.state === "AVAILABLE") available++;
    else if (a.state === "PARTIAL") partial++;
    else if (a.state === "UNAVAILABLE") unavailable++;
    shortageQty += a.shortage;
    outstandingQty += a.outstanding;
    if (a.outstanding > 0) demand.set(comboOf(i), (demand.get(comboOf(i)) ?? 0) + a.outstanding);
  }
  const shortCombos = Array.from(demand.entries())
    .map(([k, need]) => ({ k, need, have: stock.get(k)?.quantity ?? 0 }))
    .filter((x) => x.need > x.have)
    .sort((a, b) => b.need - b.have - (a.need - a.have))
    .slice(0, 8);
  const shortDetails = shortCombos.length
    ? await describeCombos(shortCombos.map((s) => s.k))
    : new Map<string, string>();

  const statusCount = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>;
  return {
    requests: {
      pending: statusCount.PENDING ?? 0,
      completed: statusCount.COMPLETED ?? 0,
      dispatched: statusCount.DISPATCHED ?? 0,
      other: statusCount.OTHER ?? 0,
      total: byStatus.reduce((s, x) => s + x._count._all, 0),
    },
    openLines: { total: openItems.filter((i) => i.issuedQty < i.quantity).length, available, partial, unavailable, shortageQty, outstandingQty },
    stock: { pieces: stockAgg._sum.quantity ?? 0, combinations: stockLines, zero: zeroLines, low: Number(lowLines[0]?.n ?? 0) },
    shortages: shortCombos.map((s) => ({ label: shortDetails.get(s.k) ?? s.k, need: s.need, have: s.have, short: s.need - s.have })),
    recentUploads,
    recentTxns,
    perWeek: perWeek.map((w) => ({ week: w.week.toISOString().slice(0, 10), requests: Number(w.requests) })),
  };
}

async function describeCombos(keys: string[]) {
  const parts = keys.map((k) => k.split("|"));
  const [colours, specs] = await Promise.all([
    prisma.colour.findMany({ where: { id: { in: parts.map((p) => p[0]) } }, include: { series: true } }),
    prisma.specOption.findMany({ where: { id: { in: parts.flatMap((p) => p.slice(1)) } } }),
  ]);
  const c = new Map(colours.map((x) => [x.id, x]));
  const s = new Map(specs.map((x) => [x.id, x.value]));
  return new Map(
    keys.map((k, i) => {
      const [cid, sz, th, fi] = parts[i];
      const col = c.get(cid);
      return [k, `${col?.name ?? "?"}${col?.code ? ` (${col.code})` : ""} · ${s.get(sz)} · ${s.get(th)} · ${s.get(fi)}`];
    }),
  );
}

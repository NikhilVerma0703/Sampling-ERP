// Seed: only reference data the ERP needs to run — the standard sizes,
// thicknesses and finishes. No colours, stock or requests are invented:
// colours come from your colour master (Colour Master page or
// `npm run import:colours -- <file.xlsx>`), stock from Add Stock.
import { ensureStandardSpecs } from "../src/lib/server/specs";
import { prisma } from "../src/lib/server/db";

async function main() {
  await ensureStandardSpecs();
  const counts = await prisma.specOption.groupBy({ by: ["kind"], _count: { _all: true } });
  console.log("Spec options:", Object.fromEntries(counts.map((c) => [c.kind, c._count._all])));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

// Command-line colour master import — same parser and rules as the Colour
// Master page. Imports the rows the page would pre-tick (new colours and
// updates WITHOUT warnings); rows with warnings or conflicts are listed and
// left for you to review on the page.
//
//   npm run import:colours -- "C:\path\PACIFIC Colors _ Master Sheet.xlsx"            (dry run)
//   npm run import:colours -- "C:\path\PACIFIC Colors _ Master Sheet.xlsx" --apply
import { readFileSync } from "node:fs";
import { parseColourMaster } from "../src/lib/excel/master-parser";
import { applyMasterImport, planMasterImport } from "../src/lib/server/colours";
import { prisma } from "../src/lib/server/db";
import { ensureStandardSpecs } from "../src/lib/server/specs";

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const apply = process.argv.includes("--apply");
  if (!file) {
    console.error('Usage: npm run import:colours -- "<colour master.xlsx>" [--apply]');
    process.exit(1);
  }
  const parsed = await parseColourMaster(readFileSync(file));
  if (!parsed.ok) throw new Error(parsed.error);
  parsed.notes.forEach((n) => console.log("•", n));
  const plan = await planMasterImport(parsed.rows);
  const count = (a: string) => plan.filter((p) => p.action === a).length;
  console.log(`New: ${count("CREATE")}, updates: ${count("UPDATE")}, unchanged: ${count("UNCHANGED")}, conflicts: ${count("CONFLICT")}`);
  const review = plan.filter((p) => !p.defaultSelected && (p.action === "CREATE" || p.action === "UPDATE" || p.action === "CONFLICT"));
  if (review.length) {
    console.log("\nLeft for review on the Colour Master page:");
    for (const p of review) console.log(`  - [${p.action}] ${p.series} ${p.code ?? "(no code)"} ${p.name}: ${[...p.changes, ...p.warnings].join("; ")}`);
  }
  const selected = new Set(plan.filter((p) => p.defaultSelected).map((p) => p.id));
  if (!apply) {
    console.log(`\nDry run: ${selected.size} row(s) would be imported. Add --apply to import.`);
    return;
  }
  await ensureStandardSpecs();
  const res = await applyMasterImport(parsed.rows, selected);
  console.log(`\nImported: ${res.created} new colour(s), ${res.updated} updated.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

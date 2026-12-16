// Sample data: about five months of realistic sampling activity on your real
// colour master (every colour of the colour master Excel, 219 of them, Eclipse included): stock
// of every colour, requests (Request Form Excel files, combined Excel sheets
// and manual entries), stock receipts and adjustments, dispatches, status
// changes and edits, ending today, so every screen, chart and MIS report shows
// real figures.
//
// TEST database (scripts/with-test-db.mjs; the name must end in "_test"):
//   npm run db:sample                              wipes the test database, imports the colour master, loads the sample data
//   npm run db:sample -- "<colour master.xlsx>"    the same, with the colour master from that file
//   npm run dev:test                               runs the app on the test database at http://localhost:3401
//
// REAL database (DATABASE_URL), to try the app at http://localhost:3400 with `npm run dev`:
//   npm run db:sample:real                         loads the sample data; your colour master stays as it is
//   npm run db:sample:clear                        lists what would be removed (dry run)
//   npm run db:sample:clear -- --apply             removes every request, stock line, dispatch and upload again,
//                                                  leaving only the colour master: do this before real use
// Both refuse to touch a real database that has requests or stock of its own
// (anything not loaded by this script), so real work can't be wiped by them.
// Once real use starts, don't load sample data again.
//
// The colour master is read with the Colour Master page's own importer: the
// rows it would leave unticked for review are left out, exactly like
// `npm run import:colours -- <file> --apply`. The file is the one given on the
// command line, else COLOUR_MASTER_FILE in .env, else
// "PACIFIC Colors _ Master Sheet.xlsx" in your Downloads folder. (The real
// database keeps the colours it already has; the file is read only if it has none.)
//
// Everything goes through the app's own services, so the stock ledger,
// balances and history obey the same rules as real use. The data is the same
// on every run for a given day, and it moves with the calendar: it always ends today.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fillRequestForm, flatRequestSheet, type FilledLine } from "../tests/helpers/request-form";
import { ColourMatcher, colourLabel } from "../src/lib/domain/colours";
import { todayIso } from "../src/lib/domain/dates";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecResult } from "../src/lib/domain/normalize";
import { parseColourMaster } from "../src/lib/excel/master-parser";
import { buildRequestTemplate } from "../src/lib/excel/request-template";
import { applyMasterImport, listColours, planMasterImport } from "../src/lib/server/colours";
import { prisma } from "../src/lib/server/db";
import { createStockEntry } from "../src/lib/server/inventory";
import { specLists } from "../src/lib/server/lookups";
import { createDispatch, createRequest, patchRequest, updateRequestItem } from "../src/lib/server/requests";
import { ensureStandardSpecs } from "../src/lib/server/specs";
import { confirmUpload, previewUpload } from "../src/lib/server/uploads";

const dbName = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname.replace(/^\//, "");
const TEST = process.env.SAMPLING_ERP_TEST_DB === "1" && dbName.endsWith("_test");
const MODE = process.argv.includes("--clear") ? "clear" : process.argv.includes("--real-db") ? "real" : TEST ? "test" : null;
if (!MODE) {
  console.error('Refusing to run. Use "npm run db:sample" (test database) or "npm run db:sample:real" (your real database).');
  process.exit(1);
}

/** Written when sample data is loaded, so the real-database commands know the activity in it is sample data. */
const SAMPLE_MARKER = "SAMPLE-DATA";
/** Everything except the colour master (series, colours, spec options) and the migrations. */
const ACTIVITY_TABLES = ["dispatch_lines", "dispatches", "stock_transactions", "stock_entries", "stock_items", "request_items", "sample_requests", "request_uploads", "counters"];
/** Audit entries of the colour master: kept when the activity is removed. */
const MASTER_AUDIT = ["Series", "Colour", "ColourMaster"];

/** How much activity the database holds, and whether it was loaded by this script. */
async function activity() {
  const [r] = await prisma.$queryRaw<Record<string, bigint>[]>`
    SELECT (SELECT COUNT(*) FROM sample_requests) AS requests, (SELECT COUNT(*) FROM request_items) AS lines,
           (SELECT COUNT(*) FROM request_uploads) AS uploads, (SELECT COUNT(*) FROM dispatches) AS dispatches,
           (SELECT COUNT(*) FROM stock_items) AS "stockLines", (SELECT COUNT(*) FROM stock_entries) AS "stockEntries",
           (SELECT COUNT(*) FROM stock_transactions) AS "stockMovements", (SELECT COUNT(*) FROM counters WHERE key = ${SAMPLE_MARKER}) AS marker`;
  const { marker, ...counts } = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)]));
  return { counts, total: Object.values(counts).reduce((s, n) => s + n, 0), sample: marker > 0 };
}

/** Stops unless the database's requests and stock (if any) were loaded by this script. */
async function onlySampleActivity() {
  const a = await activity();
  if (a.total > 0 && !a.sample) {
    console.error(
      `"${dbName}" already has requests or stock that were not loaded as sample data:`,
      a.counts,
      "\nNothing was changed. Sample data only goes into a database without real activity.",
    );
    process.exit(1);
  }
  return a;
}

/** Removes every request, stock line, dispatch, upload and their history; the colour master stays. */
async function wipeActivity() {
  await prisma.$executeRawUnsafe(`TRUNCATE ${ACTIVITY_TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY`);
  await prisma.$executeRawUnsafe(`DELETE FROM audit_logs WHERE entity NOT IN (${MASTER_AUDIT.map((e) => `'${e}'`).join(", ")})`);
}

const MASTER_FILE =
  process.argv.slice(2).find((a) => !a.startsWith("--")) ||
  process.env.COLOUR_MASTER_FILE ||
  join(homedir(), "Downloads", "PACIFIC Colors _ Master Sheet.xlsx");

// ─── deterministic randomness ───
let seed = 20261205;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const weighted = <T,>(a: readonly T[], w: (x: T, i: number) => number) => {
  const ws = a.map(w);
  let r = rnd() * ws.reduce((s, x) => s + x, 0);
  for (let i = 0; i < a.length; i++) { r -= ws[i]; if (r <= 0) return a[i]; }
  return a[a.length - 1];
};
const shuffle = <T,>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// ─── dates ───
const TODAY = todayIso();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
/** The 1st of the month `back` months before the month of `s`. */
const monthStart = (s: string, back: number) => { const d = new Date(`${s.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - back); return iso(d); };
/** The data starts on the 1st of the month five months back, and ends today. */
const START = monthStart(TODAY, 5);
const monthIndex = (s: string) => (Number(s.slice(0, 4)) - Number(START.slice(0, 4))) * 12 + Number(s.slice(5, 7)) - Number(START.slice(5, 7));
const longDate = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).replace(/ /g, "-");
/** When the colour master was "set up": a few days before the data starts. */
const SETUP = `${addDays(START, -6)} 05:00:00`;
const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
const nextWorkday = (s: string) => (dow(s) === 0 ? addDays(s, 1) : s);
const dmy = (s: string) => `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
/** Timestamps are stored as UTC wall time. */
const utc = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");

// ─── people, customers and wording ───
const SIZES = ["5x10", "8x12", "7x3.5", "10x10"] as const;
const THICK = ["20mm", "8mm"] as const;
const FINISH = ["Polish", "Leather", "Honed", "Suede"] as const;
const PEOPLE = ["Ravi Kumar", "Meera Shah", "Anil Verma", "Priya Nair", "Sunil Rao", "Kavita Joshi", "Arjun Mehta", "Neha Kapoor"];
// Customer → the salesperson who usually handles the account, and how often they ask.
const CUSTOMERS: [string, number, number][] = [
  ["Acme Kitchens", 0, 10], ["Stone Co", 1, 9], ["Urban Homes", 2, 8], ["Metro Tiles", 4, 8], ["Skyline Interiors", 0, 7],
  ["Royal Builders", 2, 7], ["Green Valley Homes", 5, 6], ["Blue Ocean Designs", 4, 6], ["Prime Surfaces", 1, 6], ["Elite Kitchens", 3, 5],
  ["Classic Marble House", 1, 5], ["Nova Constructions", 2, 5], ["Sunrise Developers", 0, 4], ["Lotus Interiors", 3, 4], ["Zenith Architects", 3, 4],
  ["Heritage Homes", 3, 3], ["Coastal Living", 5, 3], ["Vertex Studio", 2, 3], ["Orchid Spaces", 5, 2], ["Hotel Grand Palace", 0, 2],
  ["Signature Spaces", 6, 6], ["Casa Bella Interiors", 6, 5], ["The Kitchen Studio", 7, 5], ["Pinnacle Realty", 7, 4], ["Granite World", 6, 4],
  ["Imperial Projects", 7, 3], ["Silverline Builders", 4, 3], ["Aashiyana Homes", 5, 3], ["Design Den", 6, 2], ["Crystal Bath & Kitchen", 7, 2],
  ["Horizon Hospitality", 1, 2], ["Marble Arch Studio", 3, 2],
];
// Requests per working day, by month (oldest first): steady growth, then a campaign this month.
const RATE = [2.0, 2.4, 2.8, 3.2, 3.6, 5.5];
const REQ_REMARKS = ["Urgent – architect meeting on Friday", "Send along with brochure", "Customer visiting showroom next week", "Kitchen project – 3BHK", "Hotel lobby project", "Please courier to site office", "Villa project – client wants to compare whites", "Office reception counter"];
const MANUAL_REMARKS = ["Requested on call by the architect", "WhatsApp from customer", "Salesperson called from site", "Told verbally at the showroom", "Email from customer, no form"];
const LINE_REMARKS = ["For island top", "Matching backsplash", "Customer comparing finishes", "Edge profile to be discussed", "Bathroom vanity", "Staircase cladding", "Table top"];
const COURIERS: [string, () => string][] = [
  ["Blue Dart", () => String(int(10000000000, 99999999999))],
  ["DTDC", () => `D${int(100000000, 999999999)}`],
  ["Delhivery", () => String(int(1000000000000, 9999999999999))],
  ["Professional Couriers", () => `PC${int(1000000, 9999999)}`],
];

type Colour = {
  id: string; code: string | null; name: string; seriesName: string; active: boolean;
  /** Demand rank among active colours (1 = most requested); 0 for discontinued colours. */
  rank: number; pop: number;
  /** Ways this colour can be written in an Excel sheet and still be matched to it alone. */
  texts: [string, number][];
};
type Combo = { size: string; thickness: string; finish: string };
type Line = { c: Colour; s: Combo; qty: number; remark: string | null };
type NewReq = { customer: string; salesperson: string; remarks: string | null; lines: Line[] };
type Plan = {
  id: string; reqDate: string; due: string; kind: "full" | "split" | "complete" | "other" | "keep"; partialDone: boolean; salesperson: string;
  /** The day the In-charge sets Live Status to Pending (null = left blank until it is dispatched or closed). */
  ack: string | null;
  /** On the Pending day, the salesperson asks for more pieces of the first line. */
  edit: boolean;
};

/** The parsed specification; the sample values are all valid, so a failure is a bug here. */
const spec = (r: SpecResult) => {
  if (!r.ok) throw new Error(r.message);
  return r.spec;
};
const sizeValue = (s: string) => spec(normaliseSize(s)).value;

const combo = (): Combo => ({
  size: weighted(SIZES, (_, i) => [50, 25, 13, 12][i]),
  thickness: weighted(THICK, (_, i) => [82, 18][i]),
  finish: weighted(FINISH, (_, i) => [58, 22, 12, 8][i]),
});

/** Reads the colour master workbook (before anything is wiped, so a bad file changes nothing). */
async function readColourMaster() {
  const stop = (message: string): never => {
    console.error(`${message}\nGive the colour master's location:  npm run db:sample -- "<colour master.xlsx>"   (or set COLOUR_MASTER_FILE in .env)`);
    process.exit(1);
  };
  if (!existsSync(MASTER_FILE)) stop(`Colour master not found: ${MASTER_FILE}`);
  const parsed = await parseColourMaster(readFileSync(MASTER_FILE));
  if (!parsed.ok) return stop(`${MASTER_FILE}: ${parsed.error}`);
  return parsed.rows;
}

/** Empties every table of the test database (the migrations table is kept). */
async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

/** npm run db:sample:clear: removes the sample data from the real database, leaving the colour master. */
async function clear() {
  const a = await onlySampleActivity();
  if (a.total === 0) {
    await prisma.counter.deleteMany({ where: { key: SAMPLE_MARKER } });
    console.log(`"${dbName}" has no requests, stock or dispatches: nothing to remove.`);
    return;
  }
  if (!process.argv.includes("--apply")) {
    console.log(`Sample data in "${dbName}" that would be removed (the colour master stays):`, a.counts);
    console.log("Dry run: nothing was removed. To remove it:  npm run db:sample:clear -- --apply");
    return;
  }
  await wipeActivity();
  console.log(`Removed from "${dbName}":`, a.counts);
  console.log("Only the colour master is left. The app starts empty, ready for real use.");
}

/**
 * S.NO. 1, 2, 3… in the order the Colour Master lists the colours (series, then code, colours
 * without a code last, then name): the numbers the real database's colours got when S.NO. came
 * in (see the colour_serial_no migration). An import alone would follow the file's row order.
 */
async function numberInListOrder() {
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`UPDATE colours SET serial_no = -serial_no`), // out of the way first: S.NO. is unique
    prisma.$executeRawUnsafe(
      `UPDATE colours AS c SET serial_no = o.n
       FROM (SELECT co.id, ROW_NUMBER() OVER (ORDER BY s.sort_order, s.name, co.code ASC NULLS LAST, co.name, co.id) AS n
             FROM colours co JOIN series s ON s.id = co.series_id) AS o
       WHERE o.id = c.id`,
    ),
    prisma.$queryRawUnsafe(`SELECT setval(pg_get_serial_sequence('colours', 'serial_no'), COALESCE((SELECT MAX(serial_no) FROM colours), 0) + 1, false)`),
  ]);
}

async function main() {
  const t0 = Date.now();
  // The test database is rebuilt from the colour master file. The real database keeps the
  // colours it has (they are the user's), and only reads the file when it has none.
  const importMaster = MODE === "test" || (await prisma.colour.count()) === 0;
  const masterRows = importMaster ? await readColourMaster() : null;
  if (MODE === "real") await onlySampleActivity();
  console.log(`Loading sample data from ${START} to ${TODAY} into "${dbName}"…`);
  console.log(importMaster ? `Colour master: ${MASTER_FILE}` : "Colour master: the colours already in the database (kept as they are)");
  if (MODE === "test") await wipe();
  else await wipeActivity();
  await prisma.counter.create({ data: { key: SAMPLE_MARKER, value: 1 } });
  await ensureStandardSpecs();

  // ─── colour master: imported the way the Colour Master page imports it ───
  let skipped: { series: string; code: string | null; name: string }[] = [];
  if (masterRows) {
    const plan = await planMasterImport(masterRows);
    await applyMasterImport(masterRows, new Set(plan.filter((p) => p.defaultSelected).map((p) => p.id)));
    skipped = plan.filter((p) => !p.defaultSelected && p.action !== "UNCHANGED");
    await prisma.$executeRawUnsafe(`UPDATE audit_logs SET created_at = $1::timestamp`, SETUP); // colour master set-up
    await numberInListOrder();
  }
  const dtos = await listColours();
  const matcher = new ColourMatcher(dtos);
  const resolves = (text: string, id: string) => { const m = matcher.match(text); return m.ok && m.colour.id === id; };

  // Demand: active colours ranked in a fixed random order, a few best-sellers taking a large
  // share and a long tail (some never asked for). Discontinued colours are still asked for
  // now and then, from old catalogues.
  const ranked = shuffle(dtos.filter((c) => c.status === "ACTIVE").map((c) => c.id));
  const colours: Colour[] = dtos.map((c) => {
    const rank = ranked.indexOf(c.id) + 1;
    const texts: [string, number][] = [[colourLabel(c), 70]];
    if (resolves(c.name, c.id)) texts.push([c.name, 20]);
    if (c.code && resolves(c.code, c.id)) texts.push([c.code, 10]);
    if (!resolves(texts[0][0], c.id)) throw new Error(`The label of ${c.name} does not match it back`);
    return { id: c.id, code: c.code, name: c.name, seriesName: c.seriesName, active: c.status === "ACTIVE", rank, pop: rank ? 1 / rank ** 0.85 : 0.008, texts };
  });
  const colourById = new Map(colours.map((c) => [c.id, c]));
  const active = colours.filter((c) => c.active).sort((a, b) => a.rank - b.rank);
  const top = (n: number) => active.slice(0, n);
  const specByValue = new Map((await prisma.specOption.findMany()).map((s) => [s.id, s.value]));
  const pickColour = () => weighted(colours, (c) => c.pop);
  const pickActive = () => weighted(active, (c) => c.pop);

  // The blank Request Form (Excel) the salespersons fill in: the same builder as the download button.
  const template = await buildRequestTemplate({ colours: dtos, ...(await specLists()), generatedOn: START });

  // ─── helpers ───
  let lot = 0;
  const receipt = async (date: string, kind: "OPENING" | "RECEIPT", rows: (Combo & { c: Colour; qty: number })[], reference: string | null, remarks: string | null) => {
    const seen = new Set<string>();
    const uniq = rows.filter((r) => { const k = `${r.c.id}|${sizeValue(r.size)}|${r.thickness}|${r.finish}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (!uniq.length) return;
    await createStockEntry({
      kind, entryDate: date, reference, remarks,
      rows: uniq.map((r, i) => ({ rowNumber: i + 1, colourText: colourLabel(r.c), colourId: r.c.id, size: r.size, thickness: r.thickness, finish: r.finish, quantity: String(r.qty), remarks: "" })),
    });
  };

  const remaining = async (requestId: string) => {
    const items = await prisma.requestItem.findMany({ where: { requestId }, orderBy: { lineNo: "asc" } });
    return Promise.all(items.map(async (it) => {
      const st = await prisma.stockItem.findFirst({ where: { colourId: it.colourId, sizeId: it.sizeId, thicknessId: it.thicknessId, finishId: it.finishId } });
      return { id: it.id, left: it.quantity - it.issuedQty, stock: st?.quantity ?? 0 };
    }));
  };

  let dispatches = 0;
  const dispatch = async (p: Plan, date: string, lines: { requestItemId: string; quantity: number }[]) => {
    const r = rnd();
    let t: { transportMode: "COURIER" | "BY_HAND" | "CONTAINER" | "OTHER" | null; trackingNumber: string | null; handPersonName: string | null; transportOther: string | null; remarks: string | null };
    if (r < 0.58) { const [name, no] = pick(COURIERS); t = { transportMode: "COURIER", trackingNumber: no(), handPersonName: null, transportOther: null, remarks: name }; }
    else if (r < 0.8) t = { transportMode: "BY_HAND", trackingNumber: null, handPersonName: rnd() < 0.6 ? p.salesperson : pick(["Ramesh (office)", "Suresh (driver)", "Customer's representative"]), transportOther: null, remarks: null };
    else if (r < 0.85) t = { transportMode: "CONTAINER", trackingNumber: null, handPersonName: null, transportOther: null, remarks: pick(["With export container to Dubai", "With container to Colombo"]) };
    else if (r < 0.94) t = { transportMode: "OTHER", trackingNumber: null, handPersonName: null, transportOther: pick([`Shree Logistics, LR ${int(1000, 9999)}`, `VRL bus parcel ${int(10000, 99999)}`, "Collected from warehouse by customer"]), remarks: null };
    else t = { transportMode: null, trackingNumber: null, handPersonName: null, transportOther: null, remarks: null };
    await createDispatch({ requestId: p.id, idempotencyKey: `seed-${p.id}-${date}`, dispatchDate: date, ...t, lines, markDispatched: true });
    dispatches++;
  };

  // Timestamps of everything recorded since `since` are moved onto business day `day`
  // (09:00–18:00 IST), keeping their order. Today's events stay before the current time.
  const TABLES: [string, string][] = [
    ["sample_requests", "created_at"], ["sample_requests", "updated_at"], ["stock_items", "created_at"], ["stock_items", "updated_at"],
    ["stock_entries", "created_at"], ["stock_transactions", "created_at"], ["request_uploads", "created_at"], ["dispatches", "created_at"], ["audit_logs", "created_at"],
  ];
  const backdate = async (day: string, since: Date) => {
    const start = new Date(`${day}T03:30:00Z`);
    let end = new Date(`${day}T12:30:00Z`);
    if (day === TODAY) end = new Date(Math.min(end.getTime(), Date.now() - 20 * 60_000));
    const from = end > start ? start : new Date(end.getTime() - 60 * 60_000); // early in the day: the last hour before now
    for (const [table, col] of TABLES) {
      await prisma.$executeRawUnsafe(
        `WITH t AS (SELECT id, row_number() OVER (ORDER BY ${col}, id) rn, count(*) OVER () n FROM ${table} WHERE ${col} > $1::timestamp)
         UPDATE ${table} x SET ${col} = $2::timestamp + ($3::timestamp - $2::timestamp) * (t.rn::float8 / (t.n + 1)) FROM t WHERE x.id = t.id`,
        utc(since), utc(from), utc(end),
      );
    }
  };

  // ─── opening stock, on the first day: every colour of the master ───
  let since = new Date(Date.now() - 1);
  // A few slow-moving active colours have no samples in the room at all.
  const neverStocked = new Set(shuffle(active.slice(60).map((c) => c.id)).slice(0, 5));
  await receipt(START, "OPENING", [
    ...active.filter((c) => !neverStocked.has(c.id)).map((c) => ({ c, size: "5x10", thickness: "20mm", finish: "Polish", qty: int(15, 45) })),
    ...top(45).flatMap((c) => [
      { c, size: "8x12", thickness: "20mm", finish: "Polish", qty: int(8, 22) },
      { c, size: "5x10", thickness: "20mm", finish: "Leather", qty: int(6, 18) },
    ]),
    ...top(25).map((c) => ({ c, size: "7x3.5", thickness: "20mm", finish: "Polish", qty: int(8, 18) })),
    ...top(15).map((c) => ({ c, size: "5x10", thickness: "8mm", finish: "Polish", qty: int(5, 12) })),
    ...top(12).map((c) => ({ c, size: "5x10", thickness: "20mm", finish: "Honed", qty: int(4, 10) })),
    ...top(6).map((c) => ({ c, size: "10x10", thickness: "20mm", finish: "Suede", qty: int(3, 8) })),
    // Discontinued colours: what is left of them in the sample room.
    ...colours.filter((c) => !c.active && rnd() < 0.75).map((c) => ({ c, size: "5x10", thickness: "20mm", finish: "Polish", qty: int(1, 10) })),
  ], `Opening count ${longDate(START)}`, "Physical count of the sample room");
  await backdate(START, since);

  const plans: Plan[] = [];
  let requests = 0, manual = 0, formFiles = 0, combinedFiles = 0, edits = 0;

  const newPlan = (id: string, d: string, salesperson: string) => {
    const roll = rnd();
    const kind: Plan["kind"] = roll < 0.72 ? "full" : roll < 0.83 ? "split" : roll < 0.91 ? "complete" : roll < 0.96 ? "other" : "keep";
    const lead = kind === "complete" ? int(3, 10) : kind === "other" ? int(2, 6) : weighted([1, 2, 3, 4, 5], (_, i) => [30, 30, 20, 12, 8][i]);
    const ack = rnd() < 0.65 || kind === "keep" ? nextWorkday(addDays(d, 1)) : null;
    plans.push({ id, reqDate: d, due: nextWorkday(addDays(d, lead)), kind, partialDone: false, salesperson, ack, edit: !!ack && rnd() < 0.05 });
    requests++;
  };

  for (let d = START; d <= TODAY; d = addDays(d, 1)) {
    since = new Date(Date.now() - 1);
    const sunday = dow(d) === 0;

    // New arrivals on the 1st of each month.
    if (d.endsWith("-01") && d !== START) {
      await receipt(d, "RECEIPT", Array.from({ length: 12 }, () => ({ c: pickActive(), ...combo(), qty: int(10, 30) })), `New arrivals lot NA-${d.slice(5, 7)}`, "Monthly factory samples");
    }

    // Monday: restock what open requests are short of (rare specs are restocked less reliably).
    if (dow(d) === 1) {
      const open = await prisma.requestItem.findMany({
        where: { request: { OR: [{ status: null }, { status: "PENDING" }] } },
        orderBy: [{ request: { requestNo: "asc" } }, { lineNo: "asc" }],
      });
      const need = new Map<string, { c: Colour; size: string; thickness: string; finish: string; left: number; key: string[] }>();
      for (const it of open) {
        const c = colourById.get(it.colourId)!;
        if (!c.active || it.issuedQty >= it.quantity) continue;
        const key = [it.colourId, it.sizeId, it.thicknessId, it.finishId];
        const k = key.join("|");
        const e = need.get(k) ?? { c, size: specByValue.get(it.sizeId)!, thickness: specByValue.get(it.thicknessId)!, finish: specByValue.get(it.finishId)!, left: 0, key };
        e.left += it.quantity - it.issuedQty;
        need.set(k, e);
      }
      const rows: (Combo & { c: Colour; qty: number })[] = [];
      for (const e of need.values()) {
        const st = await prisma.stockItem.findFirst({ where: { colourId: e.key[0], sizeId: e.key[1], thicknessId: e.key[2], finishId: e.key[3] } });
        const short = e.left - (st?.quantity ?? 0);
        const rare = e.size === "10×10" || e.finish === "Suede" || (e.thickness === "8mm" && e.finish !== "Polish");
        if (short > 0 && rnd() < (rare ? 0.35 : 0.85)) rows.push({ c: e.c, size: e.size, thickness: e.thickness, finish: e.finish, qty: short + int(5, 15) });
      }
      if (rows.length) await receipt(d, "RECEIPT", rows, `Factory lot FL-${String(++lot).padStart(3, "0")}`, "Weekly replenishment");
    }

    // Adjustments on the 10th and 24th.
    if (d.endsWith("-10") || d.endsWith("-24")) {
      // In catalogue order (ids are random, so they would make each run pick differently).
      const items = (await prisma.stockItem.findMany({ where: { quantity: { gte: 4 } } }))
        .map((it) => ({ ...it, order: `${colourLabel(colourById.get(it.colourId)!)}|${specByValue.get(it.sizeId)}|${specByValue.get(it.thicknessId)}|${specByValue.get(it.finishId)}` }))
        .sort((a, b) => a.order.localeCompare(b.order));
      for (let n = 0; n < 2; n++) {
        const it = pick(items);
        const [direction, reason] = pick([["OUT", "Broken in handling"], ["OUT", "Damaged sample, not usable"], ["IN", "Physical count correction"], ["IN", "Sample returned by customer"]] as const);
        await createStockEntry({
          kind: "ADJUSTMENT", entryDate: d, reference: null, remarks: reason,
          rows: [{ rowNumber: 1, colourText: colourLabel(colourById.get(it.colourId)!), colourId: it.colourId, size: specByValue.get(it.sizeId)!, thickness: specByValue.get(it.thicknessId)!, finish: specByValue.get(it.finishId)!, quantity: String(int(1, 3)), direction, remarks: reason }],
        });
      }
    }

    // The In-charge acknowledges yesterday's requests: Live Status → Pending (and the odd quantity change).
    for (const p of plans) {
      if (p.ack !== d) continue;
      if (sunday) { p.ack = addDays(d, 1); continue; }
      const r = await prisma.sampleRequest.findUniqueOrThrow({ where: { id: p.id }, include: { items: { orderBy: { lineNo: "asc" }, take: 1 } } });
      if (r.status === null) await patchRequest(p.id, { status: "PENDING" });
      const first = r.items[0];
      if (p.edit && first && first.issuedQty === 0) {
        await updateRequestItem(first.id, {
          colourId: first.colourId, size: specByValue.get(first.sizeId)!, thickness: specByValue.get(first.thicknessId)!, finish: specByValue.get(first.finishId)!,
          quantity: first.quantity + int(1, 3), remarks: "Quantity increased on the salesperson's call",
        });
        edits++;
      }
    }

    // Work through requests that are due today.
    for (const p of plans) {
      if (p.due !== d) continue;
      if (sunday) { p.due = addDays(d, 1); continue; }
      if (p.kind === "keep") continue;
      if (p.kind === "complete") { await patchRequest(p.id, { status: "COMPLETED", remarks: pick(["Customer collected samples at the showroom", "Samples shown at site meeting", "Closed on salesperson's request"]) }); continue; }
      if (p.kind === "other") { await patchRequest(p.id, { status: "OTHER", statusOther: pick(["On hold – customer to confirm", "Cancelled by customer", "Awaiting site measurement"]) }); continue; }
      const lines = await remaining(p.id);
      const open = lines.filter((l) => l.left > 0);
      if (!open.length) continue;
      const age = (Date.parse(d) - Date.parse(p.reqDate)) / 86_400_000;
      if (p.kind === "split" && !p.partialDone) {
        const part = open.filter((l) => l.stock > 0).map((l) => ({ requestItemId: l.id, quantity: Math.max(1, Math.min(l.stock, Math.floor(l.left / 2))) }));
        if (part.length) { await dispatch(p, d, part); p.partialDone = true; p.kind = "full"; p.due = addDays(d, int(3, 6)); }
        else p.due = addDays(d, 1);
        continue;
      }
      if (open.every((l) => l.stock >= l.left)) {
        await dispatch(p, d, open.map((l) => ({ requestItemId: l.id, quantity: l.left })));
      } else if (age >= 12 && !p.partialDone && open.some((l) => l.stock > 0)) {
        // Waited long enough: send what is in stock, keep the rest open.
        await dispatch(p, d, open.filter((l) => l.stock > 0).map((l) => ({ requestItemId: l.id, quantity: Math.min(l.stock, l.left) })));
        p.partialDone = true;
        p.due = addDays(d, 1);
      } else if (age >= 45) {
        await patchRequest(p.id, { status: "COMPLETED", remarks: "Balance not available – closed with salesperson" });
      } else {
        p.due = addDays(d, 1);
      }
    }

    // New requests (none on Sundays): Request Form files emailed by salespersons, a combined
    // sheet now and then, and requirements passed on verbally (Add Manual Request).
    if (!sunday) {
      const rate = RATE[Math.min(monthIndex(d), RATE.length - 1)];
      const count = Math.floor(rnd() * (2 * rate + 1));
      const combined = new Map<string, NewReq[]>();
      const uploadedFor = new Set<string>(); // salesperson|customer already in an Excel file today
      for (let k = 0; k < count; k++) {
        const [cust, owner] = weighted(CUSTOMERS, (c) => c[2]);
        const customer = cust === "Acme Kitchens" && rnd() < 0.25 ? "ACME KITCHENS" : cust; // same customer, typed differently
        const salesperson = rnd() < 0.8 ? PEOPLE[owner] : pick(PEOPLE);
        const used = new Set<string>();
        const lines = Array.from({ length: weighted([1, 2, 3, 4, 5, 6], (_, i) => [38, 28, 17, 9, 5, 3][i]) }, (): Line | null => {
          const c = pickColour(); const s = combo();
          const key = `${c.id}|${s.size}|${s.thickness}|${s.finish}`;
          if (used.has(key)) return null;
          used.add(key);
          return { c, s, qty: weighted([1, 2, 3, 4, 5, 6, 8, 10], (_, i) => [14, 24, 20, 14, 10, 8, 6, 4][i]), remark: rnd() < 0.12 ? pick(LINE_REMARKS) : null };
        }).filter((x): x is Line => !!x);
        const req: NewReq = { customer, salesperson, remarks: null, lines };
        const fileKey = `${salesperson}|${customer.toLowerCase()}`;
        const route = rnd();

        if (route < 0.62 && !uploadedFor.has(fileKey)) {
          uploadedFor.add(fileKey);
          req.remarks = rnd() < 0.2 ? pick(REQ_REMARKS) : null;
          if (route < 0.45) {
            // The Request Form (Excel), filled in by the salesperson from its dropdowns and emailed in.
            const filled = await fillRequestForm(template, {
              requestDate: new Date(`${d}T00:00:00Z`), customerName: customer, salesperson, remarks: req.remarks,
              lines: lines.map((l): FilledLine => [l.c.seriesName, colourLabel(l.c), sizeValue(l.s.size), l.s.thickness, l.s.finish, l.qty, l.remark]),
            });
            const name = weighted([
              `Request Form - ${cust} - ${dmy(d)}.xlsx`,
              `${salesperson.split(" ")[0]}_${cust.replace(/[^A-Za-z0-9]+/g, "_")}_${dmy(d)}.xlsx`,
              `Sampling-Request-Form-${d}.xlsx`,
            ], (_, i) => [50, 35, 15][i]);
            const file = new File([new Uint8Array(filled)], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
            const preview = await previewUpload(file);
            const res = await confirmUpload(file, { expectedHash: preview.fileHash, corrections: {}, excluded: [], acknowledgedDuplicates: Object.keys(preview.duplicates) });
            formFiles++;
            for (const r of await prisma.sampleRequest.findMany({ where: { uploadId: res.uploadId }, select: { id: true } })) newPlan(r.id, d, salesperson);
          } else {
            const list = combined.get(salesperson) ?? [];
            list.push(req);
            combined.set(salesperson, list);
          }
        } else {
          const r = await createRequest({
            requestDate: d, customerName: customer, salesperson, source: "FORM",
            remarks: rnd() < 0.35 ? pick(rnd() < 0.5 ? MANUAL_REMARKS : REQ_REMARKS) : null,
            lines: lines.map((l) => ({ colourId: l.c.id, size: spec(normaliseSize(l.s.size)), thickness: spec(normaliseThickness(l.s.thickness)), finish: spec(normaliseFinish(l.s.finish)), quantity: l.qty, remarks: l.remark })),
          });
          manual++;
          newPlan(r.id, d, salesperson);
        }
      }

      // End of the day: a salesperson's requests sent together in one plain sheet (details on every row).
      for (const [salesperson, reqs] of combined) {
        const rows = reqs.flatMap((r) => r.lines.map((l) => ({
          requestDate: d, customerName: r.customer, salesperson,
          colour: weighted(l.c.texts, (t) => t[1])[0],
          size: l.s.size.replace("x", rnd() < 0.5 ? "x" : " x "), thickness: l.s.thickness, finish: l.s.finish, quantity: l.qty, remarks: l.remark,
        })));
        const corrections: Record<string, { colourId: string }> = {};
        const excluded: number[] = [];
        if (rnd() < 0.15) {
          // A misspelt colour, corrected in the preview.
          const i = int(0, rows.length - 1);
          const intended = reqs.flatMap((r) => r.lines)[i].c;
          rows[i].colour = intended.name.slice(0, 3) + intended.name.slice(4) + "x";
          corrections[String(2 + i)] = { colourId: intended.id };
        }
        if (rnd() < 0.1) {
          // A note row that is not a request line, excluded in the preview.
          rows.push({ requestDate: d, customerName: reqs[0].customer, salesperson, colour: "As discussed on call", size: "", thickness: "", finish: "", quantity: null as unknown as number, remarks: "see WhatsApp" });
          excluded.push(2 + rows.length - 1);
        }
        // A combined sheet (several requests, details on every row): header in row 1, data from row 2.
        const buf = await flatRequestSheet(rows.map((r) => [r.requestDate, r.customerName, r.salesperson, r.colour, r.size, r.thickness, r.finish, r.quantity, r.remarks ?? null]));
        const file = new File([new Uint8Array(buf)], `${salesperson.split(" ")[0]}_sample_requests_${dmy(d)}.xlsx`, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const preview = await previewUpload(file);
        const res = await confirmUpload(file, { expectedHash: preview.fileHash, corrections, excluded, acknowledgedDuplicates: Object.keys(preview.duplicates) });
        combinedFiles++;
        for (const r of await prisma.sampleRequest.findMany({ where: { uploadId: res.uploadId }, orderBy: { requestNo: "asc" }, select: { id: true } })) newPlan(r.id, d, salesperson);
      }
    }
    await backdate(d, since);
    if (d.endsWith("-15") || d === TODAY) console.log(`  … ${d}: ${requests} requests, ${dispatches} dispatches`);
  }

  // The colour master was set up before the first day (an existing one keeps its own dates).
  if (masterRows) {
    for (const t of ["series", "colours", "spec_options"]) await prisma.$executeRawUnsafe(`UPDATE ${t} SET created_at = $1::timestamp`, SETUP);
    await prisma.$executeRawUnsafe(`UPDATE colours SET updated_at = $1::timestamp`, SETUP);
  }
  for (const t of ["sample_requests", "stock_items"]) await prisma.$executeRawUnsafe(`UPDATE ${t} SET updated_at = created_at WHERE updated_at < created_at`);

  const [status, requested, stock] = await Promise.all([
    prisma.sampleRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.requestItem.findMany({ distinct: ["colourId"], select: { colourId: true } }),
    prisma.stockItem.aggregate({ _count: { _all: true }, _sum: { quantity: true } }),
  ]);
  console.log({
    from: START, to: TODAY,
    colours: { total: colours.length, active: active.length, discontinued: colours.length - active.length, requested: requested.length, leftOutForReview: skipped.map((p) => `${p.series} ${p.code ?? "(no code)"} ${p.name}`) },
    stock: { lines: stock._count._all, pieces: stock._sum.quantity ?? 0 },
    requests, manualEntries: manual, requestFormFiles: formFiles, combinedSheets: combinedFiles, edits, dispatches,
    status: Object.fromEntries(status.map((s) => [s.status ?? "NOT SET", s._count._all])),
    seconds: Math.round((Date.now() - t0) / 1000),
  });
}

(MODE === "clear" ? clear() : main())
  .then(() => {
    if (MODE === "test") console.log("Done. Start the app on the test database with: npm run dev:test  (http://localhost:3401)");
    if (MODE === "real") {
      console.log("Done. Open the app with: npm run dev  (http://localhost:3400). If it is already open, refresh the page.");
      console.log("Before real use, remove the sample data again:  npm run db:sample:clear -- --apply");
    }
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

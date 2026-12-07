// Sample data for the TEST database: about five months of realistic sampling
// activity (requests, Excel uploads, stock receipts, adjustments, dispatches and
// status changes) ending today, so every screen and MIS report shows real figures.
//
//   npm run db:sample     wipes the test database, then loads the sample data
//   npm run dev:test      runs the app on the test database at http://localhost:3401
//
// It only ever runs against a database whose name ends in "_test" (see
// scripts/with-test-db.mjs); your real database is never touched. Everything
// goes through the app's own services, so the stock ledger, balances and
// history obey the same rules as real use. The data is the same on every run
// for a given day, and it moves with the calendar: it always ends today.
import { flatRequestSheet } from "../tests/helpers/request-form";
import { colourLabel } from "../src/lib/domain/colours";
import { todayIso } from "../src/lib/domain/dates";
import { normaliseFinish, normaliseSize, normaliseThickness, type SpecResult } from "../src/lib/domain/normalize";
import { createColour, updateColour } from "../src/lib/server/colours";
import { prisma } from "../src/lib/server/db";
import { createStockEntry } from "../src/lib/server/inventory";
import { createDispatch, createRequest, patchRequest } from "../src/lib/server/requests";
import { ensureStandardSpecs } from "../src/lib/server/specs";
import { confirmUpload, previewUpload } from "../src/lib/server/uploads";

const dbName = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname.replace(/^\//, "");
if (process.env.SAMPLING_ERP_TEST_DB !== "1" || !dbName.endsWith("_test")) {
  console.error('Refusing to run: sample data goes only into the test database. Use "npm run db:sample".');
  process.exit(1);
}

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

// ─── master data ───
const SERIES: Record<string, [string, string, number][]> = {
  Aurora: [["1003", "Brilliant White", 9], ["1001", "Echo White", 8], ["1002", "Arva White", 5], ["1010", "Calacatta Gold", 8], ["1011", "Carrara Mist", 5], ["1012", "Statuario Ice", 4]],
  Nebula: [["3001", "Alabaster", 5], ["3002", "Cloud Grey", 4], ["3003", "Concrete", 3], ["3004", "Ash", 4], ["3005", "Pebble", 2], ["3006", "Slate", 2]],
  Kosmic: [["5071", "Paradise City", 5], ["5072", "Black Galaxy", 4], ["5073", "Star Dust", 3], ["5074", "Nero Marquina", 4], ["5075", "Emperador", 2], ["5076", "Ocean Blue", 1.5]],
  Terra: [["7001", "Sahara Beige", 3], ["7002", "Desert Sand", 2.5], ["7003", "Travertine", 2], ["7004", "Terracotta", 1.5], ["7005", "Olive", 1], ["7006", "Ivory", 2]],
  Glacier: [["9001", "Glacier White", 3], ["9002", "Frost Grey", 2], ["9003", "Polar Blue", 1.5], ["9004", "Arctic Pearl", 1]],
};
const DISCONTINUE = { code: "7005", on: monthStart(TODAY, 2) }; // Olive is dropped from the range two months ago.
const SIZES = ["5x10", "8x12", "7x3.5", "10x10"] as const;
const THICK = ["20mm", "8mm"] as const;
const FINISH = ["Polish", "Leather", "Honed", "Suede"] as const;
const PEOPLE = ["Ravi Kumar", "Meera Shah", "Anil Verma", "Priya Nair", "Sunil Rao", "Kavita Joshi"];
// Customer → the salesperson who usually handles the account.
const CUSTOMERS: [string, number, number][] = [
  ["Acme Kitchens", 0, 10], ["Stone Co", 1, 9], ["Urban Homes", 2, 8], ["Metro Tiles", 4, 8], ["Skyline Interiors", 0, 7],
  ["Royal Builders", 2, 7], ["Green Valley Homes", 5, 6], ["Blue Ocean Designs", 4, 6], ["Prime Surfaces", 1, 6], ["Elite Kitchens", 3, 5],
  ["Classic Marble House", 1, 5], ["Nova Constructions", 2, 5], ["Sunrise Developers", 0, 4], ["Lotus Interiors", 3, 4], ["Zenith Architects", 3, 4],
  ["Heritage Homes", 3, 3], ["Coastal Living", 5, 3], ["Vertex Studio", 2, 3], ["Orchid Spaces", 5, 2], ["Hotel Grand Palace", 0, 2],
];
// Requests per working day, by month (oldest first): steady growth, then a campaign this month.
const RATE = [0.7, 0.85, 1.0, 1.15, 1.3, 2.6];
const REQ_REMARKS = ["Urgent – architect meeting on Friday", "Send along with brochure", "Customer visiting showroom next week", "Kitchen project – 3BHK", "Hotel lobby project", "Please courier to site office"];
const LINE_REMARKS = ["For island top", "Matching backsplash", "Customer comparing finishes", "Edge profile to be discussed", "Bathroom vanity"];
const COURIERS: [string, () => string][] = [
  ["Blue Dart", () => String(int(10000000000, 99999999999))],
  ["DTDC", () => `D${int(100000000, 999999999)}`],
  ["Delhivery", () => String(int(1000000000000, 9999999999999))],
  ["Professional Couriers", () => `PC${int(1000000, 9999999)}`],
];

type Colour = { id: string; code: string; name: string; seriesName: string; pop: number; active: boolean };
type Combo = { size: string; thickness: string; finish: string };
type Plan = { id: string; reqDate: string; due: string; kind: "full" | "split" | "complete" | "other" | "keep"; partialDone: boolean; salesperson: string };

/** The parsed specification; the sample values are all valid, so a failure is a bug here. */
const spec = (r: SpecResult) => {
  if (!r.ok) throw new Error(r.message);
  return r.spec;
};

const combo = (): Combo => ({
  size: weighted(SIZES, (_, i) => [50, 25, 13, 12][i]),
  thickness: weighted(THICK, (_, i) => [82, 18][i]),
  finish: weighted(FINISH, (_, i) => [58, 22, 12, 8][i]),
});

/** Empties every table of the test database (the migrations table is kept). */
async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

async function main() {
  const t0 = Date.now();
  console.log(`Loading sample data from ${START} to ${TODAY} into "${dbName}"…`);
  await wipe();
  await ensureStandardSpecs();
  const colours: Colour[] = [];
  for (const [seriesName, list] of Object.entries(SERIES)) {
    for (const [code, name, pop] of list) {
      const c = await createColour(prisma, { seriesName, code, name, source: "MANUAL" });
      colours.push({ id: c.id, code, name, seriesName, pop, active: true });
    }
  }
  await prisma.$executeRawUnsafe(`UPDATE audit_logs SET created_at = $1::timestamp`, SETUP); // colour master set-up
  const specByValue = new Map((await prisma.specOption.findMany()).map((s) => [s.id, s.value]));
  const pickColour = () => weighted(colours.filter((c) => c.active), (c) => c.pop);

  // ─── helpers ───
  let lot = 0;
  const receipt = async (date: string, kind: "OPENING" | "RECEIPT", rows: (Combo & { code: string; qty: number })[], reference: string | null, remarks: string | null) => {
    const seen = new Set<string>();
    const uniq = rows.filter((r) => { const k = `${r.code}|${spec(normaliseSize(r.size)).value}|${r.thickness}|${r.finish}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (!uniq.length) return;
    await createStockEntry({
      kind, entryDate: date, reference, remarks,
      rows: uniq.map((r, i) => ({ rowNumber: i + 1, colourText: r.code, size: r.size, thickness: r.thickness, finish: r.finish, quantity: String(r.qty), remarks: "" })),
    });
  };

  const remaining = async (requestId: string) => {
    const items = await prisma.requestItem.findMany({ where: { requestId } });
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

  // ─── opening stock, on the first day ───
  let since = new Date(Date.now() - 1);
  const byPop = [...colours].sort((a, b) => b.pop - a.pop);
  await receipt(START, "OPENING", [
    ...colours.map((c) => ({ code: c.code, size: "5x10", thickness: "20mm", finish: "Polish", qty: int(25, 50) })),
    ...byPop.slice(0, 14).flatMap((c) => [
      { code: c.code, size: "8x12", thickness: "20mm", finish: "Polish", qty: int(10, 25) },
      { code: c.code, size: "5x10", thickness: "20mm", finish: "Leather", qty: int(8, 20) },
    ]),
    ...byPop.slice(0, 8).map((c) => ({ code: c.code, size: "7x3.5", thickness: "20mm", finish: "Polish", qty: int(10, 20) })),
    ...byPop.slice(0, 6).map((c) => ({ code: c.code, size: "5x10", thickness: "8mm", finish: "Polish", qty: int(6, 15) })),
  ], `Opening count ${longDate(START)}`, "Physical count of the sample room");
  await backdate(START, since);

  const plans: Plan[] = [];
  let requests = 0, uploads = 0;

  for (let d = START; d <= TODAY; d = addDays(d, 1)) {
    since = new Date(Date.now() - 1);
    const sunday = dow(d) === 0;

    if (d === DISCONTINUE.on) {
      const c = colours.find((x) => x.code === DISCONTINUE.code)!;
      await updateColour(prisma, c.id, { name: c.name, code: c.code, status: "DISCONTINUED", notes: "Dropped from the range" });
      c.active = false;
    }

    // New arrivals on the 1st of each month.
    if (d.endsWith("-01") && d !== START) {
      await receipt(d, "RECEIPT", Array.from({ length: 8 }, () => ({ code: pickColour().code, ...combo(), qty: int(10, 30) })), `New arrivals lot NA-${d.slice(5, 7)}`, "Monthly factory samples");
    }

    // Monday: restock what open requests are short of (rare specs are restocked less reliably).
    if (dow(d) === 1) {
      const open = await prisma.requestItem.findMany({
        where: { request: { status: "PENDING" } },
        include: { colour: true },
      });
      const need = new Map<string, { code: string; size: string; thickness: string; finish: string; left: number; key: string[] }>();
      for (const it of open) {
        if (it.colour.status !== "ACTIVE" || it.issuedQty >= it.quantity) continue;
        const key = [it.colourId, it.sizeId, it.thicknessId, it.finishId];
        const k = key.join("|");
        const e = need.get(k) ?? { code: it.colour.code!, size: specByValue.get(it.sizeId)!, thickness: specByValue.get(it.thicknessId)!, finish: specByValue.get(it.finishId)!, left: 0, key };
        e.left += it.quantity - it.issuedQty;
        need.set(k, e);
      }
      const rows: (Combo & { code: string; qty: number })[] = [];
      for (const e of need.values()) {
        const st = await prisma.stockItem.findFirst({ where: { colourId: e.key[0], sizeId: e.key[1], thicknessId: e.key[2], finishId: e.key[3] } });
        const short = e.left - (st?.quantity ?? 0);
        const rare = e.size === "10×10" || e.finish === "Suede" || (e.thickness === "8mm" && e.finish !== "Polish");
        if (short > 0 && rnd() < (rare ? 0.35 : 0.85)) rows.push({ code: e.code, size: e.size, thickness: e.thickness, finish: e.finish, qty: short + int(5, 15) });
      }
      if (rows.length) await receipt(d, "RECEIPT", rows, `Factory lot FL-${String(++lot).padStart(3, "0")}`, "Weekly replenishment");
    }

    // Adjustments on the 10th and 24th.
    if (d.endsWith("-10") || d.endsWith("-24")) {
      const items = await prisma.stockItem.findMany({ where: { quantity: { gte: 4 } }, include: { colour: true } });
      const it = pick(items);
      const [direction, reason] = pick([["OUT", "Broken in handling"], ["OUT", "Damaged sample, not usable"], ["IN", "Physical count correction"], ["IN", "Sample returned by customer"]] as const);
      await createStockEntry({
        kind: "ADJUSTMENT", entryDate: d, reference: null, remarks: reason,
        rows: [{ rowNumber: 1, colourText: it.colour.code!, size: specByValue.get(it.sizeId)!, thickness: specByValue.get(it.thicknessId)!, finish: specByValue.get(it.finishId)!, quantity: String(int(1, 3)), direction, remarks: reason }],
      });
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

    // New requests (none on Sundays).
    if (!sunday) {
      const rate = RATE[Math.min(monthIndex(d), RATE.length - 1)];
      const count = Math.floor(rnd() * (2 * rate + 1));
      const uploadsBySp = new Map<string, { customer: string; lines: { c: Colour; s: Combo; qty: number; remark: string | null }[] }[]>();
      const created: { id: string; salesperson: string }[] = [];
      for (let k = 0; k < count; k++) {
        const [cust, owner] = weighted(CUSTOMERS, (c) => c[2]);
        const customer = cust === "Acme Kitchens" && rnd() < 0.25 ? "ACME KITCHENS" : cust; // same customer, typed differently
        const salesperson = rnd() < 0.8 ? PEOPLE[owner] : pick(PEOPLE);
        const used = new Set<string>();
        const lines = Array.from({ length: weighted([1, 2, 3, 4], (_, i) => [50, 30, 14, 6][i]) }, () => {
          const c = pickColour(); const s = combo();
          const key = `${c.id}|${s.size}|${s.thickness}|${s.finish}`;
          if (used.has(key)) return null;
          used.add(key);
          return { c, s, qty: weighted([1, 2, 3, 4, 5, 6, 8, 10], (_, i) => [14, 24, 20, 14, 10, 8, 6, 4][i]), remark: rnd() < 0.12 ? pick(LINE_REMARKS) : null };
        }).filter((x): x is NonNullable<typeof x> => !!x);
        const list = uploadsBySp.get(salesperson) ?? [];
        if (rnd() < 0.6 && !list.some((x) => x.customer.toLowerCase() === customer.toLowerCase())) {
          list.push({ customer, lines });
          uploadsBySp.set(salesperson, list);
        } else {
          const r = await createRequest({
            requestDate: d, customerName: customer, salesperson, source: "FORM", remarks: rnd() < 0.2 ? pick(REQ_REMARKS) : null,
            lines: lines.map((l) => ({ colourId: l.c.id, size: spec(normaliseSize(l.s.size)), thickness: spec(normaliseThickness(l.s.thickness)), finish: spec(normaliseFinish(l.s.finish)), quantity: l.qty, remarks: l.remark })),
          });
          created.push({ id: r.id, salesperson });
        }
      }
      // One Excel file per salesperson for the day, imported through the upload screen's services.
      for (const [salesperson, reqs] of uploadsBySp) {
        const rows = reqs.flatMap((r) => r.lines.map((l) => ({
          requestDate: d, customerName: r.customer, salesperson,
          colour: weighted([colourLabel(l.c), l.c.name, l.c.code], (_, i) => [70, 20, 10][i]),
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
        uploads++;
        for (const r of await prisma.sampleRequest.findMany({ where: { uploadId: res.uploadId }, select: { id: true } })) created.push({ id: r.id, salesperson });
      }
      for (const r of created) {
        requests++;
        const roll = rnd();
        const kind: Plan["kind"] = roll < 0.74 ? "full" : roll < 0.84 ? "split" : roll < 0.92 ? "complete" : roll < 0.97 ? "other" : "keep";
        const lead = kind === "complete" ? int(3, 10) : kind === "other" ? int(2, 6) : weighted([1, 2, 3, 4, 5], (_, i) => [30, 30, 20, 12, 8][i]);
        plans.push({ id: r.id, reqDate: d, due: nextWorkday(addDays(d, lead)), kind, partialDone: false, salesperson: r.salesperson });
      }
    }
    await backdate(d, since);
  }

  // The colour master was set up before the first day.
  for (const t of ["series", "colours", "spec_options"]) await prisma.$executeRawUnsafe(`UPDATE ${t} SET created_at = $1::timestamp`, SETUP);
  await prisma.$executeRawUnsafe(
    `UPDATE colours SET updated_at = CASE WHEN status = 'ACTIVE' THEN $1::timestamp ELSE $2::timestamp END`,
    SETUP, `${DISCONTINUE.on} 04:00:00`,
  );
  for (const t of ["sample_requests", "stock_items"]) await prisma.$executeRawUnsafe(`UPDATE ${t} SET updated_at = created_at WHERE updated_at < created_at`);

  const status = await prisma.sampleRequest.groupBy({ by: ["status"], _count: { _all: true } });
  console.log({
    from: START, to: TODAY,
    colours: colours.length, requests, uploads, dispatches,
    status: Object.fromEntries(status.map((s) => [s.status, s._count._all])),
    seconds: Math.round((Date.now() - t0) / 1000),
  });
}

main()
  .then(() => {
    console.log("Done. Start the app on the test database with: npm run dev:test  (http://localhost:3401)");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

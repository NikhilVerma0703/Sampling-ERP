import { createHash } from "node:crypto";
import { Prisma, type ColourSource, type ColourStatus } from "@prisma/client";
import { ColourMatcher, colourLabel, type ColourRef } from "@/lib/domain/colours";
import { cleanText, normKey } from "@/lib/domain/normalize";
import type { MasterRow } from "@/lib/excel/master-parser";
import { audit } from "./audit";
import { prisma, type Tx } from "./db";
import { BusinessError } from "./result";

export type ColourDto = ColourRef & { seriesId: string; status: ColourStatus };

export async function listColours(db: Tx = prisma): Promise<ColourDto[]> {
  const rows = await db.colour.findMany({
    include: { series: { select: { name: true, sortOrder: true } } },
  });
  return rows
    .map((c) => ({ id: c.id, name: c.name, code: c.code, seriesId: c.seriesId, seriesName: c.series.name, status: c.status, _o: c.series.sortOrder }))
    .sort(
      (a, b) =>
        a._o - b._o ||
        a.seriesName.localeCompare(b.seriesName) ||
        Number(a.code === null) - Number(b.code === null) || // colours without a code last
        (a.code ?? "").localeCompare(b.code ?? "", undefined, { numeric: true }) ||
        a.name.localeCompare(b.name),
    )
    .map(({ _o, ...c }) => c);
}

export async function listSeries(db: Tx = prisma) {
  return db.series.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } });
}

export async function colourMatcher(db: Tx = prisma): Promise<ColourMatcher> {
  return new ColourMatcher(await listColours(db));
}

async function findOrCreateSeries(tx: Tx, name: string): Promise<string> {
  const clean = cleanText(name);
  const key = normKey(clean);
  if (!key) throw new BusinessError("Series is required", { seriesName: "Series is required" });
  const existing = await tx.series.findUnique({ where: { nameKey: key }, select: { id: true } });
  if (existing) return existing.id;
  const max = await tx.series.aggregate({ _max: { sortOrder: true } });
  const created = await tx.series.create({ data: { name: clean, nameKey: key, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
  await audit(tx, "Series", created.id, "create", { name: clean });
  return created.id;
}

export type NewColourInput = { seriesId?: string | null; seriesName?: string | null; code?: string | null; name: string; source?: ColourSource };

/**
 * Adds a colour without touching existing ones. Refuses a duplicate name in the
 * same series and a code already used by another colour.
 */
export async function createColour(tx: Tx, input: NewColourInput): Promise<ColourDto> {
  const name = cleanText(input.name);
  const nameKey = normKey(name);
  if (!nameKey) throw new BusinessError("Colour Name is required", { name: "Colour Name is required" });
  if (name.length > 80) throw new BusinessError("Colour Name is too long", { name: "Max 80 characters" });
  const code = cleanText(input.code) || null;
  if (code && !/^[A-Za-z0-9-]{1,20}$/.test(code)) {
    throw new BusinessError("Colour Code may contain only letters, digits and '-'", { code: "Letters, digits and '-' only" });
  }

  let seriesId = input.seriesId ?? null;
  if (seriesId) {
    const s = await tx.series.findUnique({ where: { id: seriesId }, select: { id: true } });
    if (!s) throw new BusinessError("Series not found", { seriesId: "Pick a series" });
  } else {
    seriesId = await findOrCreateSeries(tx, input.seriesName ?? "");
  }

  const dupName = await tx.colour.findUnique({
    where: { seriesId_nameKey: { seriesId, nameKey } },
    include: { series: true },
  });
  if (dupName) {
    throw new BusinessError(`"${dupName.name}" already exists in ${dupName.series.name}`, { name: "Already exists in this series" });
  }
  if (code) {
    const dupCode = await tx.colour.findUnique({ where: { code } });
    if (dupCode) throw new BusinessError(`Code ${code} is already used by "${dupCode.name}"`, { code: "Code already in use" });
  }
  const c = await tx.colour.create({
    data: { seriesId, code, name, nameKey, source: input.source ?? "MANUAL" },
    include: { series: true },
  });
  await audit(tx, "Colour", c.id, "create", { name, code, series: c.series.name, source: c.source });
  return { id: c.id, name: c.name, code: c.code, seriesId: c.seriesId, seriesName: c.series.name, status: c.status };
}

/** Removes a series that no longer has any colour (e.g. a misspelt series whose colours were all moved). */
async function dropSeriesIfEmpty(tx: Tx, seriesId: string): Promise<string | null> {
  const s = await tx.series.findUnique({ where: { id: seriesId }, select: { name: true, _count: { select: { colours: true } } } });
  if (!s || s._count.colours > 0) return null;
  await tx.series.delete({ where: { id: seriesId } });
  await audit(tx, "Series", seriesId, "delete", { name: s.name, reason: "no colours left" });
  return s.name;
}

export type ColourEdit = {
  /** An existing series picked from the list… */
  seriesId?: string | null;
  /** …or a series name typed in (an existing series when only case / spacing differ, otherwise a new one). Neither = keep the series. */
  seriesName?: string | null;
  name: string;
  code: string | null;
  status: ColourStatus;
  notes?: string | null;
};

/**
 * Edits a colour in place: series, name, code, status and notes. Stock lines
 * and request lines point at the colour's id, so they all follow the change
 * (Stock Balance, Request Form, requests, MIS…) with nothing else to rewrite.
 * Request lines keep their "recorded as" snapshot, so history still shows
 * what the line was entered as.
 */
export async function updateColour(tx: Tx, id: string, input: ColourEdit) {
  // One change to a colour at a time (another edit, or a delete, waits for this one).
  await tx.$queryRaw`SELECT id FROM colours WHERE id = ${id} FOR UPDATE`;
  const before = await tx.colour.findUnique({ where: { id }, include: { series: true } });
  if (!before) throw new BusinessError("This colour no longer exists. Refresh the page.");
  const name = cleanText(input.name);
  const nameKey = normKey(name);
  if (!nameKey) throw new BusinessError("Colour Name is required", { name: "Required" });
  if (name.length > 80) throw new BusinessError("Colour Name is too long", { name: "Max 80 characters" });
  const code = cleanText(input.code) || null;
  if (code && !/^[A-Za-z0-9-]{1,20}$/.test(code)) {
    throw new BusinessError("Colour Code may contain only letters, digits and '-'", { code: "Letters, digits and '-' only" });
  }

  let seriesId = before.seriesId;
  if (input.seriesId) {
    const s = await tx.series.findUnique({ where: { id: input.seriesId }, select: { id: true } });
    if (!s) throw new BusinessError("That series no longer exists. Refresh the page and pick again.", { seriesId: "Pick a series" });
    seriesId = s.id;
  } else if (cleanText(input.seriesName)) {
    if (cleanText(input.seriesName).length > 60) throw new BusinessError("Series Name is too long", { seriesName: "Max 60 characters" });
    seriesId = await findOrCreateSeries(tx, input.seriesName ?? "");
  }

  if (seriesId !== before.seriesId || nameKey !== before.nameKey) {
    const dup = await tx.colour.findUnique({ where: { seriesId_nameKey: { seriesId, nameKey } }, include: { series: true } });
    if (dup && dup.id !== id) {
      throw new BusinessError(`"${dup.name}" already exists in ${dup.series.name}`, { name: `Already exists in ${dup.series.name}` });
    }
  }
  if (code && code !== before.code) {
    const dup = await tx.colour.findUnique({ where: { code } });
    if (dup) throw new BusinessError(`Code ${code} is already used by "${dup.name}"`, { code: "Code already in use" });
  }
  const after = await tx.colour.update({
    where: { id },
    data: { seriesId, name, nameKey, code, status: input.status, notes: input.notes ?? null },
    include: { series: true },
  });
  const seriesRemoved = seriesId !== before.seriesId ? await dropSeriesIfEmpty(tx, before.seriesId) : null;
  await audit(tx, "Colour", id, "update", {
    before: { series: before.series.name, name: before.name, code: before.code, status: before.status, notes: before.notes },
    after: { series: after.series.name, name, code, status: input.status, notes: input.notes ?? null },
    ...(seriesRemoved ? { seriesRemoved } : {}),
  });
  return { name: after.name, seriesName: after.series.name, seriesRemoved };
}

// ───────────────────────────── Delete a colour ─────────────────────────────

/** What deleting a colour takes with it. Shown in the confirm dialog, and checked again under lock before anything is deleted. */
export type ColourDeleteImpact = {
  colour: { id: string; serialNo: number; name: string; code: string | null; seriesName: string };
  stock: {
    /** Stock lines (colour + size + thickness + finish) of this colour. */
    combinations: number;
    /** Pieces currently on hand across those lines. */
    pieces: number;
    /** Stock ledger rows of those lines. */
    ledgerRows: number;
    /** Stock entries (SE-…) that hold only this colour, so nothing is left in them. */
    entriesRemoved: number;
  };
  requests: {
    /** Request lines of this colour. */
    lines: number;
    /** Requests with at least one such line. */
    requests: number;
    /** Requests whose every line is this colour: deleted entirely. */
    removed: number;
    removedNos: string[];
    /** Pieces already issued against those lines. */
    issuedPieces: number;
    dispatchLines: number;
    /** Dispatches (DS-…) whose every line is this colour: deleted entirely. */
    dispatchesRemoved: number;
  };
  /** The colour is the last one in its series, so the series goes too. */
  seriesRemoved: boolean;
};

/** The numbers the In-charge confirmed; a delete stops if they changed in between. */
export function impactKey(i: ColourDeleteImpact): string {
  const { stock: s, requests: r } = i;
  return [s.combinations, s.pieces, s.ledgerRows, s.entriesRemoved, r.lines, r.requests, r.removed, r.issuedPieces, r.dispatchLines, r.dispatchesRemoved].join(":");
}

async function planColourDelete(db: Tx, id: string) {
  const c = await db.colour.findUnique({ where: { id }, include: { series: { include: { _count: { select: { colours: true } } } } } });
  if (!c) throw new BusinessError("This colour no longer exists. Refresh the page.");
  const [[stock], [lines], removedRequests, removedDispatches, removedEntries] = await Promise.all([
    db.$queryRaw<{ combinations: number; pieces: number; ledger_rows: number }[]>`
      SELECT (SELECT COUNT(*) FROM stock_items WHERE colour_id = ${id})::int AS combinations,
             (SELECT COALESCE(SUM(quantity), 0) FROM stock_items WHERE colour_id = ${id})::int AS pieces,
             (SELECT COUNT(*) FROM stock_transactions t JOIN stock_items si ON si.id = t.stock_item_id WHERE si.colour_id = ${id})::int AS ledger_rows`,
    db.$queryRaw<{ lines: number; requests: number; issued: number; dispatch_lines: number }[]>`
      SELECT COUNT(*)::int AS lines,
             COUNT(DISTINCT request_id)::int AS requests,
             COALESCE(SUM(issued_qty), 0)::int AS issued,
             (SELECT COUNT(*) FROM dispatch_lines dl JOIN request_items ri ON ri.id = dl.request_item_id WHERE ri.colour_id = ${id})::int AS dispatch_lines
      FROM request_items WHERE colour_id = ${id}`,
    db.$queryRaw<{ id: string; request_no: string }[]>`
      SELECT r.id, r.request_no FROM sample_requests r
      WHERE EXISTS (SELECT 1 FROM request_items i WHERE i.request_id = r.id AND i.colour_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM request_items i WHERE i.request_id = r.id AND i.colour_id <> ${id})
      ORDER BY r.request_no`,
    db.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM dispatches d
      WHERE EXISTS (SELECT 1 FROM dispatch_lines dl JOIN request_items i ON i.id = dl.request_item_id WHERE dl.dispatch_id = d.id AND i.colour_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM dispatch_lines dl JOIN request_items i ON i.id = dl.request_item_id WHERE dl.dispatch_id = d.id AND i.colour_id <> ${id})`,
    db.$queryRaw<{ id: string }[]>`
      SELECT e.id FROM stock_entries e
      WHERE EXISTS (SELECT 1 FROM stock_transactions t JOIN stock_items si ON si.id = t.stock_item_id WHERE t.stock_entry_id = e.id AND si.colour_id = ${id})
        AND NOT EXISTS (SELECT 1 FROM stock_transactions t JOIN stock_items si ON si.id = t.stock_item_id WHERE t.stock_entry_id = e.id AND si.colour_id <> ${id})`,
  ]);
  const impact: ColourDeleteImpact = {
    colour: { id: c.id, serialNo: c.serialNo, name: c.name, code: c.code, seriesName: c.series.name },
    stock: { combinations: stock.combinations, pieces: stock.pieces, ledgerRows: stock.ledger_rows, entriesRemoved: removedEntries.length },
    requests: {
      lines: lines.lines,
      requests: lines.requests,
      removed: removedRequests.length,
      removedNos: removedRequests.map((r) => r.request_no),
      issuedPieces: lines.issued,
      dispatchLines: lines.dispatch_lines,
      dispatchesRemoved: removedDispatches.length,
    },
    seriesRemoved: c.series._count.colours <= 1,
  };
  return {
    colour: c,
    impact,
    removedRequestIds: removedRequests.map((r) => r.id),
    removedDispatchIds: removedDispatches.map((d) => d.id),
    removedEntryIds: removedEntries.map((e) => e.id),
  };
}

/** Read-only: what a delete would take with it. */
export async function colourDeleteImpact(id: string, db: Tx = prisma): Promise<ColourDeleteImpact> {
  return (await planColourDelete(db, id)).impact;
}

/**
 * Permanently deletes a colour and everything that only exists because of it,
 * in ONE transaction (all or nothing), leaving no reference to it behind:
 * - its stock lines and their stock ledger rows (Stock Balance, Stock Ledger);
 * - stock entries left empty;
 * - its request lines and the dispatch lines issued against them; dispatches
 *   left empty; requests left without any line. The other requests keep their
 *   other lines, renumbered 1, 2, 3 …, and their history notes the removal;
 * - its series, when it was the series' last colour.
 *
 * `confirmedKey` is impactKey() of the numbers the In-charge saw. Everything is
 * locked first and counted again; if anything changed in between, nothing is
 * deleted and they are asked to look again.
 */
export async function deleteColour(id: string, confirmedKey: string) {
  return prisma.$transaction(
    async (tx) => {
      // Lock order matches the rest of the ERP: requests first (as every request change does), then the colour.
      const reqIds = (await tx.requestItem.findMany({ where: { colourId: id }, select: { requestId: true }, distinct: ["requestId"] })).map((r) => r.requestId);
      if (reqIds.length) await tx.$queryRaw`SELECT id FROM sample_requests WHERE id IN (${Prisma.join(reqIds)}) ORDER BY id FOR UPDATE`;
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM colours WHERE id = ${id} FOR UPDATE`;
      if (locked.length === 0) throw new BusinessError("This colour no longer exists. Refresh the page.");
      // With the colour locked no new stock or request line can point at it; wait for stock movements in progress.
      await tx.$queryRaw`SELECT id FROM stock_items WHERE colour_id = ${id} ORDER BY id FOR UPDATE`;
      const nowReqIds = await tx.requestItem.findMany({ where: { colourId: id }, select: { requestId: true }, distinct: ["requestId"] });
      if (nowReqIds.some((r) => !reqIds.includes(r.requestId))) {
        throw new BusinessError("This colour was just added to another request. Open Delete again to see the latest numbers.");
      }

      const plan = await planColourDelete(tx, id);
      if (impactKey(plan.impact) !== confirmedKey) {
        throw new BusinessError("The stock or requests of this colour changed since you opened this. Check the new numbers and confirm again.");
      }
      const { colour, impact, removedRequestIds, removedDispatchIds, removedEntryIds } = plan;
      const label = colourLabel({ name: colour.name, code: colour.code, seriesName: colour.series.name });

      // Request lines, for the requests' own history (read before they go).
      const lines = await tx.requestItem.findMany({
        where: { colourId: id },
        select: { requestId: true, lineNo: true, quantity: true, issuedQty: true, size: true, thickness: true, finish: true, request: { select: { requestNo: true, customerName: true, salesperson: true } } },
        orderBy: [{ requestId: "asc" }, { lineNo: "asc" }],
      });
      const removedReq = new Set(removedRequestIds);

      // 1. Dispatch lines issued against this colour (same lines, whether reached by request line or stock line).
      await tx.$executeRaw`
        DELETE FROM dispatch_lines
        WHERE request_item_id IN (SELECT id FROM request_items WHERE colour_id = ${id})
           OR stock_item_id IN (SELECT id FROM stock_items WHERE colour_id = ${id})`;
      // 2. The colour's stock ledger.
      await tx.$executeRaw`DELETE FROM stock_transactions WHERE stock_item_id IN (SELECT id FROM stock_items WHERE colour_id = ${id})`;
      // 3. Dispatches / requests that are now empty. Any other ledger row still pointing at them is unlinked, its text keeping the story.
      const goneDispatches = [...removedDispatchIds];
      if (removedRequestIds.length) {
        const ofRemoved = await tx.dispatch.findMany({ where: { requestId: { in: removedRequestIds } }, select: { id: true } });
        for (const d of ofRemoved) if (!goneDispatches.includes(d.id)) goneDispatches.push(d.id);
      }
      if (goneDispatches.length || removedRequestIds.length) {
        const note = `colour ${label} deleted`;
        await tx.$executeRaw`
          UPDATE stock_transactions
          SET dispatch_id = NULL, request_id = NULL, remarks = CONCAT_WS(' · ', NULLIF(remarks, ''), ${note})
          WHERE ${goneDispatches.length ? Prisma.sql`dispatch_id IN (${Prisma.join(goneDispatches)})` : Prisma.sql`FALSE`}
             OR ${removedRequestIds.length ? Prisma.sql`request_id IN (${Prisma.join(removedRequestIds)})` : Prisma.sql`FALSE`}`;
      }
      if (goneDispatches.length) {
        await tx.dispatchLine.deleteMany({ where: { dispatchId: { in: goneDispatches } } });
        await tx.dispatch.deleteMany({ where: { id: { in: goneDispatches } } });
      }
      // 4. Request lines, then requests left without any line.
      await tx.requestItem.deleteMany({ where: { colourId: id } });
      if (removedRequestIds.length) await tx.sampleRequest.deleteMany({ where: { id: { in: removedRequestIds } } });
      // 5. The other requests keep their lines, numbered 1, 2, 3 … again.
      const keptReqIds = reqIds.filter((r) => !removedReq.has(r));
      for (const r of keptReqIds) await renumberRequestLines(tx, r);
      // 6. Stock entries left empty, the stock lines, the colour, and its series when nothing is left in it.
      if (removedEntryIds.length) await tx.stockEntry.deleteMany({ where: { id: { in: removedEntryIds } } });
      await tx.stockItem.deleteMany({ where: { colourId: id } });
      await tx.colour.delete({ where: { id } });
      const seriesRemoved = await dropSeriesIfEmpty(tx, colour.seriesId);

      // History: on each request touched, and on the colour itself.
      const reason = `Colour ${label} deleted from the Colour Master`;
      for (const l of lines) {
        if (removedReq.has(l.requestId)) continue;
        await audit(tx, "SampleRequest", l.requestId, "remove-line", {
          line: l.lineNo,
          // One text: the history shows the fields in the order the database keeps them, not the order written here.
          colour: `${colour.name} · ${l.size.value} · ${l.thickness.value} · ${l.finish.value}`,
          quantity: l.quantity,
          ...(l.issuedQty ? { issued: l.issuedQty } : {}),
          reason,
        });
      }
      for (const rid of removedRequestIds) {
        const own = lines.filter((l) => l.requestId === rid);
        const r = own[0]?.request;
        await audit(tx, "SampleRequest", rid, "delete", {
          requestNo: r?.requestNo ?? null,
          customer: r?.customerName ?? null,
          salesperson: r?.salesperson ?? null,
          lines: own.length,
          reason,
        });
      }
      await audit(tx, "Colour", id, "delete", {
        serialNo: colour.serialNo,
        series: colour.series.name,
        code: colour.code,
        name: colour.name,
        status: colour.status,
        ...impact.stock,
        requestLines: impact.requests.lines,
        requests: impact.requests.requests,
        requestsRemoved: impact.requests.removedNos,
        issuedPieces: impact.requests.issuedPieces,
        dispatchLines: impact.requests.dispatchLines,
        dispatchesRemoved: impact.requests.dispatchesRemoved,
        ...(seriesRemoved ? { seriesRemoved } : {}),
      });
      return { name: colour.name, seriesName: colour.series.name, seriesRemoved, impact };
    },
    { timeout: 60_000 },
  );
}

/**
 * Numbers a request's lines 1, 2, 3 … in their current order (two steps: line numbers are unique per request).
 * Same as renumberLines in requests.ts, kept here because requests.ts → inventory.ts → colours.ts already import each other in that direction.
 */
async function renumberRequestLines(tx: Tx, requestId: string) {
  await tx.$executeRaw`UPDATE request_items SET line_no = -line_no WHERE request_id = ${requestId}`;
  await tx.$executeRaw`
    UPDATE request_items AS i SET line_no = n.rn
    FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY line_no DESC) AS rn FROM request_items WHERE request_id = ${requestId}) AS n
    WHERE i.id = n.id`;
}

// ───────────────────────── Colour master import ─────────────────────────

export type MasterPlanAction = "CREATE" | "UPDATE" | "UNCHANGED" | "CONFLICT";

export type MasterPlanRow = MasterRow & {
  id: string;
  action: MasterPlanAction;
  /** What would change on an existing colour, in words. */
  changes: string[];
  existingId: string | null;
  /** Pre-ticked in the preview? Rows with warnings or conflicts start unticked. */
  defaultSelected: boolean;
};

/** Compares the parsed sheet with the database. Writes nothing. */
export async function planMasterImport(rows: MasterRow[], db: Tx = prisma): Promise<MasterPlanRow[]> {
  const existing = await db.colour.findMany({ include: { series: true } });
  const byCode = new Map(existing.filter((c) => c.code).map((c) => [c.code!, c]));
  const byName = new Map(existing.map((c) => [`${c.series.nameKey}|${c.nameKey}`, c]));

  return rows.map((r, i) => {
    const id = `${r.sheet}:${r.row}:${i}`;
    const nameKeyFull = `${normKey(r.series)}|${normKey(r.name)}`;
    const codeHit = r.code ? byCode.get(r.code) : undefined;
    const nameHit = byName.get(nameKeyFull);
    const base = { ...r, id, changes: [] as string[] };

    if (codeHit && normKey(codeHit.name) !== normKey(r.name)) {
      return {
        ...base,
        action: "CONFLICT" as const,
        existingId: codeHit.id,
        changes: [`Code ${r.code} already belongs to "${codeHit.name}" (${codeHit.series.name}). Rename it on the Colour Master page if intended.`],
        defaultSelected: false,
      };
    }
    const hit = codeHit ?? nameHit;
    if (!hit) {
      return { ...base, action: "CREATE" as const, existingId: null, defaultSelected: r.warnings.length === 0 };
    }
    if (normKey(hit.series.name) !== normKey(r.series)) {
      return {
        ...base,
        action: "CONFLICT" as const,
        existingId: hit.id,
        changes: [`"${hit.name}" is in series ${hit.series.name} in the ERP, but ${r.series} in the sheet`],
        defaultSelected: false,
      };
    }
    const changes: string[] = [];
    if (r.code && !hit.code) changes.push(`add code ${r.code}`);
    if (r.status && r.status !== hit.status) changes.push(`status ${hit.status} → ${r.status}`);
    if (changes.length === 0) return { ...base, action: "UNCHANGED" as const, existingId: hit.id, defaultSelected: false };
    return { ...base, action: "UPDATE" as const, existingId: hit.id, changes, defaultSelected: r.warnings.length === 0 };
  });
}

export function fileHash(buf: Buffer | ArrayBuffer): string {
  return createHash("sha256").update(Buffer.from(buf as ArrayBuffer)).digest("hex");
}

/**
 * Applies the ticked rows of a plan in one transaction. The plan is recomputed
 * here from the file (never taken from the browser), so only the selection
 * comes from the user.
 */
export async function applyMasterImport(rows: MasterRow[], selectedIds: Set<string>) {
  return prisma.$transaction(
    async (tx) => {
      const plan = await planMasterImport(rows, tx);
      let created = 0, updated = 0;
      // Series in the order they appear in the sheet.
      for (const p of plan) {
        if (!selectedIds.has(p.id)) continue;
        if (p.action === "CREATE") {
          const seriesId = await findOrCreateSeries(tx, p.series);
          await tx.colour.create({
            data: {
              seriesId,
              code: p.code,
              name: cleanText(p.name),
              nameKey: normKey(p.name),
              status: p.status ?? "ACTIVE",
              source: "MASTER_IMPORT",
            },
          });
          created++;
        } else if (p.action === "UPDATE" && p.existingId) {
          const data: { code?: string; status?: ColourStatus } = {};
          if (p.code) {
            const current = await tx.colour.findUniqueOrThrow({ where: { id: p.existingId } });
            if (!current.code) data.code = p.code;
          }
          if (p.status) data.status = p.status;
          await tx.colour.update({ where: { id: p.existingId }, data });
          updated++;
        }
      }
      await audit(tx, "ColourMaster", "import", "import", { created, updated, selected: selectedIds.size });
      return { created, updated };
    },
    { timeout: 60_000 },
  );
}

import { createHash } from "node:crypto";
import type { ColourSource, ColourStatus } from "@prisma/client";
import { ColourMatcher, type ColourRef } from "@/lib/domain/colours";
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

export async function updateColour(
  tx: Tx,
  id: string,
  input: { name: string; code: string | null; status: ColourStatus; notes?: string | null },
) {
  const before = await tx.colour.findUnique({ where: { id } });
  if (!before) throw new BusinessError("Colour not found");
  const name = cleanText(input.name);
  const nameKey = normKey(name);
  if (!nameKey) throw new BusinessError("Colour Name is required", { name: "Required" });
  const code = cleanText(input.code) || null;
  if (nameKey !== before.nameKey) {
    const dup = await tx.colour.findUnique({ where: { seriesId_nameKey: { seriesId: before.seriesId, nameKey } } });
    if (dup) throw new BusinessError(`"${dup.name}" already exists in this series`, { name: "Already exists" });
  }
  if (code && code !== before.code) {
    const dup = await tx.colour.findUnique({ where: { code } });
    if (dup) throw new BusinessError(`Code ${code} is already used by "${dup.name}"`, { code: "Code already in use" });
  }
  await tx.colour.update({ where: { id }, data: { name, nameKey, code, status: input.status, notes: input.notes ?? null } });
  await audit(tx, "Colour", id, "update", {
    before: { name: before.name, code: before.code, status: before.status },
    after: { name, code, status: input.status },
  });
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

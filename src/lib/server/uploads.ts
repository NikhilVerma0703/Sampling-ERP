// Excel request uploads.
//
// Two steps, and the server parses the file in BOTH of them:
//   preview  → parse + validate, write nothing, return rows for the In-charge to check
//   confirm  → parse the same file again, apply the In-charge's corrections and
//              exclusions, re-validate, and import everything in ONE transaction.
// The browser only ever sends the file plus "row 12: colour = X" style
// corrections, so original values always come from the file itself and are
// kept in the upload history next to the corrections.

import type { Prisma } from "@prisma/client";
import { ColourMatcher } from "@/lib/domain/colours";
import { validateRequestRows, type RowInput } from "@/lib/domain/request-rows";
import type { StockLine } from "@/lib/domain/stock-options";
import { parseRequestWorkbook } from "@/lib/excel/request-parser";
import { audit } from "./audit";
import { fileHash, listColours } from "./colours";
import { prisma } from "./db";
import { fingerprintOf, findByFingerprint, insertRequest, type NewRequestLine } from "./requests";
import { BusinessError } from "./result";
import { listSpecOptions, toSpecRefs } from "./specs";
import { colourStockLines } from "./stock-options";

export type UploadPreview = {
  fileName: string;
  fileHash: string;
  fileSize: number;
  sheetName: string;
  blankRowsSkipped: number;
  extraColumns: string[];
  rows: RowInput[];
  /** Same file already imported. */
  alreadyImported: { uploadId: string; at: Date; requestNos: string[] } | null;
  /** Requests in this file that match an existing request (by group key). */
  duplicates: Record<string, { requestNo: string; id: string; createdAt: Date }>;
  /** Live stock of every specification of each colour in the file (for the stock analysis). */
  stock: StockLine[];
  stockCheckedAt: string;
};

const MAX_BYTES = 10 * 1024 * 1024;

function checkFile(file: File) {
  if (!file || file.size === 0) throw new BusinessError("Choose an Excel file to upload.");
  if (file.size > MAX_BYTES) throw new BusinessError("The file is larger than 10 MB.");
  if (!/\.xlsx$/i.test(file.name)) {
    throw new BusinessError(
      /\.xls$/i.test(file.name)
        ? "Old .xls files are not supported. Open it in Excel and Save As .xlsx."
        : /\.csv$/i.test(file.name)
          ? "Upload the .xlsx request template (CSV files lose the dropdown values)."
          : "Only .xlsx Excel files can be uploaded.",
    );
  }
}

async function readAndParse(file: File) {
  checkFile(file);
  const buf = Buffer.from(await file.arrayBuffer());
  const parsed = await parseRequestWorkbook(buf);
  if (!parsed.ok) throw new BusinessError(parsed.error);
  if (parsed.rows.length === 0) throw new BusinessError("The sheet has the right columns but no filled rows.");
  return { buf, parsed, hash: fileHash(buf) };
}

async function validationContext() {
  const [colours, specs] = await Promise.all([listColours(), listSpecOptions()]);
  return { matcher: new ColourMatcher(colours), specs: toSpecRefs(specs) };
}

/** Group key → request fingerprint, for groups whose every row is valid. */
function groupFingerprints(result: ReturnType<typeof validateRequestRows>) {
  const map = new Map<string, string>();
  for (const g of result.groups) {
    const rows = result.rows.filter((r) => r.groupKey === g.key && !r.excluded);
    if (rows.some((r) => !r.values)) continue;
    const v0 = rows[0].values!;
    map.set(
      g.key,
      fingerprintOf({
        requestDate: v0.requestDate,
        customerName: v0.customerName,
        salesperson: v0.salesperson,
        lines: rows.map((r) => ({
          colourId: r.values!.colour.id,
          size: r.values!.size,
          thickness: r.values!.thickness,
          finish: r.values!.finish,
          quantity: r.values!.quantity,
        })),
      }),
    );
  }
  return map;
}

async function duplicatesFor(result: ReturnType<typeof validateRequestRows>) {
  const fps = groupFingerprints(result);
  const found = await findByFingerprint(Array.from(fps.values()));
  const out: UploadPreview["duplicates"] = {};
  for (const [key, fp] of fps) {
    const hit = found.find((f) => f.fingerprint === fp);
    if (hit) out[key] = { requestNo: hit.requestNo, id: hit.id, createdAt: hit.createdAt };
  }
  return out;
}

async function previouslyImported(hash: string) {
  const prev = await prisma.requestUpload.findFirst({
    where: { fileHash: hash, status: "IMPORTED" },
    include: { requests: { select: { requestNo: true } } },
  });
  return prev ? { uploadId: prev.id, at: prev.createdAt, requestNos: prev.requests.map((r) => r.requestNo) } : null;
}

export async function previewUpload(file: File): Promise<UploadPreview> {
  const { parsed, hash } = await readAndParse(file);
  const ctx = await validationContext();
  const result = validateRequestRows(parsed.rows, new Set(), ctx);
  const colourIds = result.rows.flatMap((r) => (r.colour ? [r.colour.id] : []));
  return {
    fileName: file.name,
    fileHash: hash,
    fileSize: file.size,
    sheetName: parsed.sheetName,
    blankRowsSkipped: parsed.blankRowsSkipped,
    extraColumns: parsed.extraColumns,
    rows: parsed.rows,
    alreadyImported: await previouslyImported(hash),
    duplicates: await duplicatesFor(result),
    stock: await colourStockLines(colourIds),
    stockCheckedAt: new Date().toISOString(),
  };
}

/** Re-checks duplicates after the In-charge has corrected rows (group keys can change). */
export async function recheckDuplicates(rows: RowInput[], excluded: number[]) {
  const ctx = await validationContext();
  return duplicatesFor(validateRequestRows(rows, new Set(excluded), ctx));
}

export type ConfirmPayload = {
  expectedHash: string;
  corrections: Record<string, Partial<RowInput>>;
  excluded: number[];
  acknowledgedDuplicates: string[];
  notes?: string | null;
};

const EDITABLE: (keyof RowInput)[] = [
  "requestDate", "customerName", "salesperson", "colourText", "colourId", "size", "thickness", "finish", "quantity", "remarks",
];

export async function confirmUpload(file: File, payload: ConfirmPayload) {
  const { parsed, hash } = await readAndParse(file);
  if (hash !== payload.expectedHash) {
    throw new BusinessError("The file changed since the preview. Upload it again to review the current content.");
  }
  const prev = await previouslyImported(hash);
  if (prev) {
    throw new BusinessError(`This exact file was already imported (${prev.requestNos.join(", ")}). It can't be imported twice.`);
  }

  // Apply corrections — only to known rows and only to editable fields.
  const original = new Map(parsed.rows.map((r) => [r.rowNumber, r]));
  const corrected: RowInput[] = parsed.rows.map((r) => {
    const c = payload.corrections[String(r.rowNumber)];
    if (!c) return r;
    const next: RowInput = { ...r };
    for (const k of EDITABLE) {
      if (k in c) (next as Record<string, unknown>)[k] = (c as Record<string, unknown>)[k] ?? (k === "colourId" ? null : "");
    }
    return next;
  });
  const excluded = new Set(payload.excluded.filter((n) => original.has(n)));

  const ctx = await validationContext();
  const result = validateRequestRows(corrected, excluded, ctx);
  const invalid = result.rows.filter((r) => !r.excluded && r.errors.length > 0);
  if (invalid.length > 0) {
    throw new BusinessError(
      `${invalid.length} row(s) still need correction (e.g. row ${invalid[0].rowNumber}: ${invalid[0].errors[0].message}). Correct or exclude them.`,
    );
  }
  if (result.groups.length === 0) throw new BusinessError("Every row is excluded — there is nothing to import.");

  const dups = await duplicatesFor(result);
  const unacknowledged = Object.keys(dups).filter((k) => !payload.acknowledgedDuplicates.includes(k));
  if (unacknowledged.length) {
    throw new BusinessError(
      `Request(s) identical to ${unacknowledged.map((k) => dups[k].requestNo).join(", ")} are already in the ERP. Tick "import anyway" or exclude those rows.`,
    );
  }

  const correctedCount = parsed.rows.filter((r) => payload.corrections[String(r.rowNumber)]).length;

  return prisma.$transaction(
    async (tx) => {
      // Two confirms of the same file at once (two tabs, a double submit): the second waits here, then sees the first import.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${hash}))`;
      const again = await tx.requestUpload.findFirst({ where: { fileHash: hash, status: "IMPORTED" }, include: { requests: { select: { requestNo: true } } } });
      if (again) {
        throw new BusinessError(`This exact file was already imported (${again.requests.map((r) => r.requestNo).join(", ")}). It can't be imported twice.`);
      }
      const upload = await tx.requestUpload.create({
        data: {
          fileName: file.name,
          fileHash: hash,
          fileSize: file.size,
          status: "IMPORTED",
          sheetName: parsed.sheetName,
          totalRows: parsed.rows.length,
          importedRows: result.rows.filter((r) => !r.excluded).length,
          excludedRows: excluded.size,
          correctedRows: correctedCount,
          requestCount: result.groups.length,
          rowsSnapshot: [],
          notes: payload.notes || null,
        },
      });

      const requestNoByGroup = new Map<string, string>();
      for (const g of result.groups) {
        const rows = result.rows.filter((r) => r.groupKey === g.key && !r.excluded);
        const v0 = rows[0].values!;
        const lines: NewRequestLine[] = rows.map((r) => ({
          colourId: r.values!.colour.id,
          size: r.values!.size,
          thickness: r.values!.thickness,
          finish: r.values!.finish,
          quantity: r.values!.quantity,
          remarks: r.values!.remarks,
          sourceRow: r.rowNumber,
        }));
        const req = await insertRequest(tx, {
          requestDate: v0.requestDate,
          customerName: v0.customerName,
          salesperson: v0.salesperson,
          remarks: g.remarks,
          source: "UPLOAD",
          uploadId: upload.id,
          lines,
        });
        requestNoByGroup.set(g.key, req.requestNo);
      }

      const snapshot = result.rows.map((r) => ({
        rowNumber: r.rowNumber,
        original: original.get(r.rowNumber),
        corrected: payload.corrections[String(r.rowNumber)] ? r.input : null,
        excluded: r.excluded,
        requestNo: r.groupKey && !r.excluded ? requestNoByGroup.get(r.groupKey) ?? null : null,
        colour: r.values ? { id: r.values.colour.id, name: r.values.colour.name, code: r.values.colour.code, series: r.values.colour.seriesName } : null,
      }));
      await tx.requestUpload.update({ where: { id: upload.id }, data: { rowsSnapshot: snapshot as unknown as Prisma.InputJsonValue } });
      await audit(tx, "RequestUpload", upload.id, "import", {
        fileName: file.name,
        requests: Array.from(requestNoByGroup.values()),
        rows: result.rows.length,
        excluded: excluded.size,
        corrected: correctedCount,
      });
      return { uploadId: upload.id, requestNos: Array.from(requestNoByGroup.values()), lines: result.rows.filter((r) => !r.excluded).length };
    },
    { timeout: 120_000 },
  );
}

export async function listUploads(page = 1, pageSize = 20) {
  const [rows, total] = await Promise.all([
    prisma.requestUpload.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { requests: { select: { id: true, requestNo: true, customerName: true } } },
    }),
    prisma.requestUpload.count(),
  ]);
  return { rows, total, page, pageSize };
}

export async function getUpload(id: string) {
  return prisma.requestUpload.findUnique({
    where: { id },
    include: { requests: { select: { id: true, requestNo: true, customerName: true, salesperson: true, _count: { select: { items: true } } } } },
  });
}

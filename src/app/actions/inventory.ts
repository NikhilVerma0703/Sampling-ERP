"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ColourMatcher, colourLabel } from "@/lib/domain/colours";
import { validateStockRows, type StockRowInput, type StockRowResult } from "@/lib/domain/stock-rows";
import { parseStockWorkbook } from "@/lib/excel/stock-excel";
import { fileHash, listColours } from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { createStockEntry } from "@/lib/server/inventory";
import { BusinessError, fail, ok, type ActionResult } from "@/lib/server/result";
import { listSpecOptions } from "@/lib/server/specs";
import { isoDate, stockEntrySchema, zodFieldErrors } from "@/lib/validation/schemas";

function revalidateStock() {
  revalidatePath("/inventory");
  revalidatePath("/inventory/transactions");
  revalidatePath("/requests");
  revalidatePath("/mis", "layout");
}

export async function createStockEntryAction(
  input: unknown,
): Promise<ActionResult<{ entryNo: string; lines: number; added: number; removed: number }>> {
  const parsed = stockEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) };
  const v = parsed.data;
  try {
    const byId = new Map((await listColours()).map((c) => [c.id, c]));
    const wrongSeries: Record<string, string> = {};
    v.lines.forEach((l, i) => {
      const c = byId.get(l.colourId);
      if (c && l.seriesId && c.seriesId !== l.seriesId) wrongSeries[`lines.${i}.colourId`] = `${c.name} is not in the chosen series`;
    });
    if (Object.keys(wrongSeries).length) return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: wrongSeries };
    const rows: StockRowInput[] = v.lines.map((l, i) => ({
      rowNumber: i + 1,
      colourText: byId.get(l.colourId) ? colourLabel(byId.get(l.colourId)!) : "",
      colourId: l.colourId,
      size: l.size,
      thickness: l.thickness,
      finish: l.finish,
      quantity: String(l.quantity),
      direction: l.direction,
      remarks: l.remarks ?? "",
    }));
    const res = await createStockEntry({ kind: v.kind, entryDate: v.entryDate, reference: v.reference, remarks: v.remarks, rows });
    revalidateStock();
    return ok(res, `${res.entryNo} saved — ${res.lines} line(s)`);
  } catch (e) {
    return fail(e);
  }
}

async function readStockFile(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new BusinessError("Choose an Excel file.");
  if (!/\.xlsx$/i.test(file.name)) throw new BusinessError("Only .xlsx files can be uploaded.");
  const buf = Buffer.from(await file.arrayBuffer());
  const parsed = await parseStockWorkbook(buf);
  if (!parsed.ok) throw new BusinessError(parsed.error);
  if (parsed.rows.length === 0) throw new BusinessError("The sheet has no filled rows.");
  return { file, parsed, hash: fileHash(buf) };
}

export async function previewStockUploadAction(
  form: FormData,
): Promise<ActionResult<{ rows: StockRowResult[]; hash: string; fileName: string; alreadyImported: string | null }>> {
  try {
    const { file, parsed, hash } = await readStockFile(form);
    const [colours, specs, dup] = await Promise.all([
      listColours(),
      listSpecOptions(),
      prisma.stockEntry.findUnique({ where: { fileHash: hash }, select: { entryNo: true } }),
    ]);
    const rows = validateStockRows(parsed.rows, {
      matcher: new ColourMatcher(colours),
      knownSpecs: new Set(specs.map((s) => `${s.kind}|${s.valueKey}`)),
    });
    return ok({ rows, hash, fileName: file.name, alreadyImported: dup?.entryNo ?? null });
  } catch (e) {
    return fail(e);
  }
}

const stockUploadMeta = z.object({
  kind: z.enum(["OPENING", "RECEIPT"]),
  entryDate: isoDate,
  reference: z.string().max(120).optional().nullable(),
  remarks: z.string().max(500).optional().nullable(),
  hash: z.string(),
  /** Row number → colour picked by the In-charge for rows whose colour wasn't recognised. */
  colourPicks: z.record(z.string()).default({}),
});

export async function confirmStockUploadAction(form: FormData): Promise<ActionResult<{ entryNo: string; lines: number; added: number }>> {
  try {
    const meta = stockUploadMeta.parse(JSON.parse(String(form.get("payload") ?? "{}")));
    const { file, parsed, hash } = await readStockFile(form);
    if (hash !== meta.hash) throw new BusinessError("The file changed since the preview — preview it again.");
    const rows = parsed.rows.map((r) => ({ ...r, colourId: meta.colourPicks[String(r.rowNumber)] ?? null }));
    const res = await createStockEntry({
      kind: meta.kind,
      entryDate: meta.entryDate,
      reference: meta.reference,
      remarks: meta.remarks,
      rows,
      file: { name: file.name, hash },
    });
    revalidateStock();
    return ok(res, `${res.entryNo} saved — ${res.lines} line(s), ${res.added} pcs added`);
  } catch (e) {
    return fail(e);
  }
}

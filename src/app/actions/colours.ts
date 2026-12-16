"use server";

import { revalidatePath } from "next/cache";
import { parseColourMaster } from "@/lib/excel/master-parser";
import {
  applyMasterImport,
  colourDeleteImpact,
  createColour,
  deleteColour,
  fileHash,
  impactKey,
  planMasterImport,
  updateColour,
  type ColourDeleteImpact,
  type ColourDto,
  type MasterPlanRow,
} from "@/lib/server/colours";
import { prisma } from "@/lib/server/db";
import { BusinessError, fail, ok, type ActionResult } from "@/lib/server/result";
import { colourEditSchema, newColourSchema, zodFieldErrors } from "@/lib/validation/schemas";

export async function addColourAction(input: unknown): Promise<ActionResult<ColourDto>> {
  const parsed = newColourSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) };
  try {
    const c = await prisma.$transaction((tx) => createColour(tx, { ...parsed.data, source: "MANUAL" }));
    revalidatePath("/colours");
    revalidatePath("/request-form");
    return ok(c, `${c.name} added to ${c.seriesName}`);
  } catch (e) {
    return fail(e);
  }
}

/** A colour change shows on every page that lists colours, stock or requests, so all of them are refreshed. */
function revalidateEverywhere() {
  revalidatePath("/", "layout");
}

export async function updateColourAction(id: string, input: unknown): Promise<ActionResult> {
  const parsed = colourEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error) };
  if (!parsed.data.seriesId && !parsed.data.seriesName) {
    return { ok: false, error: "Choose a series.", fieldErrors: { seriesId: "Choose a series" } };
  }
  try {
    const r = await prisma.$transaction((tx) => updateColour(tx, id, parsed.data));
    revalidateEverywhere();
    return ok(undefined, r.seriesRemoved ? `Colour updated. Series ${r.seriesRemoved} had no colours left and was removed.` : "Colour updated");
  } catch (e) {
    return fail(e);
  }
}

export async function colourDeleteImpactAction(id: string): Promise<ActionResult<ColourDeleteImpact & { key: string }>> {
  try {
    const impact = await colourDeleteImpact(id);
    return ok({ ...impact, key: impactKey(impact) });
  } catch (e) {
    return fail(e);
  }
}

/** `confirmedKey` = the numbers shown in the confirm dialog; the delete stops if they changed since. */
export async function deleteColourAction(id: string, confirmedKey: string): Promise<ActionResult> {
  if (typeof id !== "string" || typeof confirmedKey !== "string" || !confirmedKey) return { ok: false, error: "Open Delete again and confirm." };
  try {
    const r = await deleteColour(id, confirmedKey);
    revalidateEverywhere();
    return ok(undefined, `${r.name} (${r.seriesName}) permanently deleted${r.seriesRemoved ? `, with series ${r.seriesRemoved}` : ""}`);
  } catch (e) {
    return fail(e);
  }
}

async function readMaster(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new BusinessError("Choose the colour master Excel file.");
  if (!/\.xlsx$/i.test(file.name)) throw new BusinessError("Only .xlsx files can be imported.");
  const buf = Buffer.from(await file.arrayBuffer());
  const parsed = await parseColourMaster(buf);
  if (!parsed.ok) throw new BusinessError(parsed.error);
  return { parsed, hash: fileHash(buf) };
}

export async function previewMasterAction(form: FormData): Promise<ActionResult<{ plan: MasterPlanRow[]; notes: string[]; hash: string }>> {
  try {
    const { parsed, hash } = await readMaster(form);
    return ok({ plan: await planMasterImport(parsed.rows), notes: parsed.notes, hash });
  } catch (e) {
    return fail(e);
  }
}

export async function applyMasterAction(form: FormData): Promise<ActionResult<{ created: number; updated: number }>> {
  try {
    const { parsed, hash } = await readMaster(form);
    if (form.get("hash") !== hash) throw new BusinessError("The file changed since the preview — preview it again.");
    const selected = new Set(JSON.parse(String(form.get("selected") ?? "[]")) as string[]);
    if (selected.size === 0) throw new BusinessError("Tick at least one row to import.");
    const res = await applyMasterImport(parsed.rows, selected);
    revalidatePath("/colours");
    return ok(res, `${res.created} colour(s) added, ${res.updated} updated`);
  } catch (e) {
    return fail(e);
  }
}

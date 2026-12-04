"use server";

import { revalidatePath } from "next/cache";
import type { RowInput } from "@/lib/domain/request-rows";
import { BusinessError, fail, ok, type ActionResult } from "@/lib/server/result";
import { confirmUpload, previewUpload, recheckDuplicates, type UploadPreview } from "@/lib/server/uploads";

function fileFrom(form: FormData): File {
  const f = form.get("file");
  if (!(f instanceof File)) throw new BusinessError("Choose an Excel file to upload.");
  return f;
}

export async function previewUploadAction(form: FormData): Promise<ActionResult<UploadPreview>> {
  try {
    return ok(await previewUpload(fileFrom(form)));
  } catch (e) {
    return fail(e);
  }
}

export async function recheckDuplicatesAction(rows: RowInput[], excluded: number[]): Promise<ActionResult<UploadPreview["duplicates"]>> {
  try {
    return ok(await recheckDuplicates(rows, excluded));
  } catch (e) {
    return fail(e);
  }
}

export async function confirmUploadAction(form: FormData): Promise<ActionResult<{ uploadId: string; requestNos: string[]; lines: number }>> {
  try {
    const payload = JSON.parse(String(form.get("payload") ?? "{}"));
    const res = await confirmUpload(fileFrom(form), {
      expectedHash: String(payload.expectedHash ?? ""),
      corrections: payload.corrections && typeof payload.corrections === "object" ? payload.corrections : {},
      excluded: Array.isArray(payload.excluded) ? payload.excluded.map(Number) : [],
      acknowledgedDuplicates: Array.isArray(payload.acknowledgedDuplicates) ? payload.acknowledgedDuplicates.map(String) : [],
      notes: typeof payload.notes === "string" ? payload.notes.slice(0, 1000) : null,
    });
    revalidatePath("/requests");
    revalidatePath("/uploads");
    revalidatePath("/mis", "layout");
    return ok(res, `Imported ${res.requestNos.length} request(s) with ${res.lines} line(s)`);
  } catch (e) {
    return fail(e);
  }
}

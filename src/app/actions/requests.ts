"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { normaliseFinish, normaliseSize, normaliseThickness } from "@/lib/domain/normalize";
import {
  addRequestItems,
  createDispatch,
  createRequest,
  deleteRequest,
  deleteRequestItem,
  patchRequest,
  updateRequest,
  updateRequestItem,
} from "@/lib/server/requests";
import { fail, ok, type ActionResult } from "@/lib/server/result";
import {
  dispatchSchema,
  itemEditSchema,
  requestFormSchema,
  requestPatchSchema,
  requestUpdateSchema,
  specEntrySchema,
  zodFieldErrors,
} from "@/lib/validation/schemas";

function spec(s: { size: string; thickness: string; finish: string }) {
  const a = normaliseSize(s.size), b = normaliseThickness(s.thickness), c = normaliseFinish(s.finish);
  if (!a.ok || !b.ok || !c.ok) throw new Error("Specification was validated by the schema");
  return { size: a.spec, thickness: b.spec, finish: c.spec };
}

function revalidateRequests(id?: string) {
  revalidatePath("/requests");
  revalidatePath("/mis", "layout");
  revalidatePath("/inventory");
  if (id) revalidatePath(`/requests/${id}`);
}

const invalid = (error: z.ZodError) => ({ ok: false as const, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(error) });

export async function createRequestAction(input: unknown): Promise<ActionResult<{ id: string; requestNo: string }>> {
  const parsed = requestFormSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  try {
    const r = await createRequest({
      requestDate: v.requestDate,
      customerName: v.customerName,
      salesperson: v.salesperson,
      remarks: v.remarks,
      source: "FORM",
      lines: v.colours.flatMap((c) => c.specs.map((s) => ({ colourId: c.colourId, ...spec(s), quantity: s.quantity, remarks: s.remarks }))),
    });
    revalidateRequests(r.id);
    return ok({ id: r.id, requestNo: r.requestNo }, `Request ${r.requestNo} saved`);
  } catch (e) {
    return fail(e);
  }
}

export async function updateRequestAction(id: string, input: unknown): Promise<ActionResult> {
  const parsed = requestUpdateSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const r = await updateRequest(id, parsed.data);
    revalidateRequests(id);
    return ok(undefined, r.changed ? "Request updated" : "No changes to save");
  } catch (e) {
    return fail(e);
  }
}

/** Inline edit from the management table. Only the keys that were sent are changed. */
export async function patchRequestAction(id: string, input: Record<string, unknown>): Promise<ActionResult> {
  const parsed = requestPatchSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const sent = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in input));
    await patchRequest(id, sent);
    revalidateRequests(id);
    return ok(undefined, "Saved");
  } catch (e) {
    return fail(e);
  }
}

export async function updateItemAction(itemId: string, input: unknown): Promise<ActionResult> {
  const parsed = itemEditSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const requestId = await updateRequestItem(itemId, parsed.data);
    revalidateRequests(requestId);
    return ok(undefined, "Line updated");
  } catch (e) {
    return fail(e);
  }
}

const addItemsSchema = z.object({
  requestId: z.string().min(1),
  lines: z.array(specEntrySchema.extend({ colourId: z.string().min(1, "Pick a colour") })).min(1),
});

export async function addItemsAction(input: unknown): Promise<ActionResult> {
  const parsed = addItemsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    await addRequestItems(
      parsed.data.requestId,
      parsed.data.lines.map((l) => ({ colourId: l.colourId, ...spec(l), quantity: l.quantity, remarks: l.remarks })),
    );
    revalidateRequests(parsed.data.requestId);
    return ok(undefined, "Line added");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteItemAction(itemId: string): Promise<ActionResult> {
  try {
    const requestId = await deleteRequestItem(itemId);
    revalidateRequests(requestId);
    return ok(undefined, "Line removed");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRequestAction(id: string): Promise<ActionResult> {
  try {
    await deleteRequest(id);
    revalidateRequests();
    return ok(undefined, "Request deleted");
  } catch (e) {
    return fail(e);
  }
}

export async function dispatchAction(
  input: unknown,
): Promise<ActionResult<{ dispatchNo: string; id: string; duplicate: boolean; statusChanged: boolean }>> {
  const parsed = dispatchSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    const r = await createDispatch(parsed.data);
    revalidateRequests(parsed.data.requestId);
    revalidatePath("/inventory/transactions");
    return ok(r, r.duplicate ? `Already recorded as ${r.dispatchNo} — stock was not deducted again` : `${r.dispatchNo} recorded and stock deducted`);
  } catch (e) {
    return fail(e);
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { normaliseFinish, normaliseSize, normaliseThickness } from "@/lib/domain/normalize";
import { listColours } from "@/lib/server/colours";
import { specLists } from "@/lib/server/lookups";
import {
  addRequestItems,
  createDispatch,
  createRequest,
  deleteRequest,
  deleteRequestItem,
  editRequest,
  patchRequest,
  updateRequest,
  updateRequestItem,
} from "@/lib/server/requests";
import { fail, ok, type ActionResult } from "@/lib/server/result";
import {
  deleteRequestSchema,
  dispatchSchema,
  itemEditSchema,
  requestFormSchema,
  requestEditSchema,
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
  revalidatePath("/history");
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

/** Colours and size / thickness / finish lists for the Edit dialog, loaded when it is first opened. */
export async function requestEditOptionsAction() {
  const [colours, specs] = await Promise.all([listColours(), specLists()]);
  return { colours, specs };
}

/** Saves the whole request from the Edit dialog (fields and colour lines) in one transaction. */
export async function editRequestAction(id: string, input: unknown): Promise<ActionResult> {
  const parsed = requestEditSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  try {
    // Size / thickness / finish text is normalised and matched to the master lists inside editRequest.
    const r = await editRequest(id, parsed.data);
    revalidateRequests(id);
    return ok(undefined, r.changed ? "Request saved" : "No changes to save");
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

/** Deletes a request and its colour lines; `stock` says what happens to pieces already issued (see deleteRequest). */
export async function deleteRequestAction(id: string, stock?: "KEEP" | "RETURN"): Promise<ActionResult> {
  const parsed = deleteRequestSchema.safeParse({ id, stock });
  if (!parsed.success) return { ok: false, error: "Choose what happens to the issued stock." };
  try {
    const r = await deleteRequest(parsed.data.id, parsed.data.stock);
    revalidateRequests();
    revalidatePath("/inventory/transactions");
    const tail = r.stock === "RETURN" ? `; ${r.pieces} pcs returned to stock` : r.stock === "KEEP" ? `; stock left as issued (${r.pieces} pcs)` : "";
    return ok(undefined, `${r.requestNo} deleted${tail}`);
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

// Every server action returns this shape, so forms can show a message and
// per-field errors without try/catch in the UI.
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export class BusinessError extends Error {
  constructor(message: string, public fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "BusinessError";
  }
}

export function ok<T>(data: T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
}

/** Turns thrown errors into an ActionResult. Unknown errors are logged, not shown raw. */
export function fail(e: unknown): { ok: false; error: string; fieldErrors?: Record<string, string> } {
  if (e instanceof BusinessError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors };
  const code = (e as { code?: string })?.code;
  if (code === "P2002") return { ok: false, error: "This record already exists (duplicate)." };
  if (code === "P2034") return { ok: false, error: "Another change happened at the same time. Please try again." };
  const msg = (e as Error)?.message ?? "";
  if (/violates check constraint "stock_items_quantity_non_negative"/.test(msg)) {
    return { ok: false, error: "Not enough stock — the balance cannot go below zero." };
  }
  if (/request_items_issued_within_requested/.test(msg)) {
    return { ok: false, error: "That would issue more than was requested." };
  }
  console.error(e);
  return { ok: false, error: "Something went wrong while saving. Nothing was changed." };
}

import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";

export async function audit(tx: Tx, entity: string, entityId: string, action: string, changes?: Prisma.InputJsonValue) {
  await tx.auditLog.create({ data: { entity, entityId, action, changes } });
}

/** Only the fields whose value actually changed: { field: [before, after] }. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of Object.keys(after)) {
    const a = before[k] ?? null;
    const b = after[k] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [a, b];
  }
  return out;
}

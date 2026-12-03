import type { SpecKind } from "@prisma/client";
import { STANDARD_FINISHES, STANDARD_SIZES, STANDARD_THICKNESSES } from "@/lib/domain/constants";
import { normaliseSpec, type SpecNormalised } from "@/lib/domain/normalize";
import type { SpecRef } from "@/lib/domain/request-rows";
import { BusinessError } from "./result";
import { prisma, type Tx } from "./db";

export type SpecOptionDto = { id: string; kind: SpecKind; value: string; valueKey: string; isStandard: boolean };

export async function listSpecOptions(db: Tx = prisma): Promise<SpecOptionDto[]> {
  return db.specOption.findMany({
    select: { id: true, kind: true, value: true, valueKey: true, isStandard: true },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { value: "asc" }],
  });
}

export function toSpecRefs(options: SpecOptionDto[]): SpecRef[] {
  return options.map((o) => ({ kind: o.kind, value: o.value, valueKey: o.valueKey }));
}

/** Makes sure the standard sizes / thicknesses / finishes exist. Safe to run any number of times. */
export async function ensureStandardSpecs(db: Tx = prisma) {
  const rows: { kind: SpecKind; raw: string; order: number }[] = [
    ...STANDARD_SIZES.map((raw, i) => ({ kind: "SIZE" as const, raw, order: i })),
    ...STANDARD_THICKNESSES.map((raw, i) => ({ kind: "THICKNESS" as const, raw, order: i })),
    ...STANDARD_FINISHES.map((raw, i) => ({ kind: "FINISH" as const, raw, order: i })),
  ];
  await db.specOption.createMany({
    data: rows.map((r) => {
      const n = normaliseSpec(r.kind, r.raw);
      if (!n.ok) throw new Error(`bad standard spec ${r.raw}`);
      return { kind: r.kind, value: n.spec.value, valueKey: n.spec.key, isStandard: true, sortOrder: r.order };
    }),
    skipDuplicates: true,
  });
}

/** Finds the option for an already-normalised value, creating it ("Other") if new. */
export async function resolveSpec(tx: Tx, kind: SpecKind, spec: SpecNormalised): Promise<string> {
  const found = await tx.specOption.findUnique({ where: { kind_valueKey: { kind, valueKey: spec.key } }, select: { id: true } });
  if (found) return found.id;
  await tx.specOption.createMany({ data: [{ kind, value: spec.value, valueKey: spec.key }], skipDuplicates: true });
  const created = await tx.specOption.findUniqueOrThrow({ where: { kind_valueKey: { kind, valueKey: spec.key } }, select: { id: true } });
  return created.id;
}

/** Normalises raw text and resolves it; throws a BusinessError naming the field when invalid. */
export async function resolveSpecText(tx: Tx, kind: SpecKind, raw: string, field: string): Promise<{ id: string; spec: SpecNormalised }> {
  const n = normaliseSpec(kind, raw);
  if (!n.ok) throw new BusinessError(n.message, { [field]: n.message });
  return { id: await resolveSpec(tx, kind, n.spec), spec: n.spec };
}

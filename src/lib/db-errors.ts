import { Prisma } from "@prisma/client";

/**
 * Violación de unicidad (P2002) → texto con los campos o el nombre del índice. Con Prisma 7 y el
 * adaptador `pg`, `meta.target` ya no viene: el índice está en `meta.driverAdapterError.cause.constraint`
 * (p. ej. `persons_idTypeId_idNumberHash_key` o un índice parcial creado a mano). Devuelve
 * `null` si el error no es de unicidad.
 */
export function uniqueViolationTarget(e: unknown): string | null {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return null;
  const meta = (e.meta ?? {}) as {
    target?: unknown;
    driverAdapterError?: { cause?: { constraint?: { fields?: unknown; index?: unknown } } };
  };
  const c = meta.driverAdapterError?.cause?.constraint;
  const parts = [meta.target, c?.fields, c?.index].flatMap((v) => (Array.isArray(v) ? v : v ? [v] : [])).map(String);
  return parts.join(",") || "unique";
}

import type { PrismaClient } from "@prisma/client";
import { blindIndex, encryptCompanions, encryptField, FIELD_PREFIX } from "./field-crypto";

/**
 * Migración en sitio de los campos sensibles a cifrado por sobre (SEC-013). Idempotente:
 * solo toca valores que aún no empiezan con `ef1:`, y llena los índices ciegos que falten.
 * Debe correr con el rol DUEÑO (`scripts/db-owner.mjs`): suspende el trigger de inmutabilidad
 * de `access_records` solo durante la actualización (los registros cerrados no se editan por
 * ninguna otra vía).
 */
const TARGETS: { table: string; key: string; column: string; field: string; hash: string | null }[] = [
  { table: "persons", key: "id", column: "idNumber", field: "idNumber", hash: "idNumberHash" },
  { table: "persons", key: "id", column: "phone", field: "phone", hash: null },
  { table: "employees", key: "id", column: "phone", field: "phone", hash: null },
  { table: "driver_profiles", key: "personId", column: "licenseNumber", field: "licenseNumber", hash: "licenseNumberHash" },
  { table: "restricted_entries", key: "id", column: "idNumber", field: "idNumber", hash: "idNumberHash" },
  { table: "access_records", key: "id", column: "idNumber", field: "idNumber", hash: "idNumberHash" },
  { table: "cargo_access", key: "id", column: "licenseNumber", field: "licenseNumber", hash: "licenseNumberHash" },
  { table: "pension_stays", key: "id", column: "licenseNumber", field: "licenseNumber", hash: "licenseNumberHash" },
];

const BATCH = 1000;

export async function encryptExistingFields(db: PrismaClient, log: (msg: string) => void = () => undefined): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await db.$executeRawUnsafe(`ALTER TABLE "access_records" DISABLE TRIGGER access_records_guard`);
  try {
    for (const t of TARGETS) {
      let total = 0;
      for (;;) {
        const rows = await db.$queryRawUnsafe<{ k: string; v: string }[]>(
          `SELECT "${t.key}" AS k, "${t.column}" AS v FROM "${t.table}" WHERE "${t.column}" IS NOT NULL AND "${t.column}" NOT LIKE '${FIELD_PREFIX}%' LIMIT ${BATCH}`,
        );
        if (!rows.length) break;
        const ids = rows.map((r) => r.k);
        const enc = rows.map((r) => encryptField(t.field, r.v));
        if (t.hash) {
          const hashes = rows.map((r) => blindIndex(r.v));
          await db.$executeRawUnsafe(
            `UPDATE "${t.table}" AS x SET "${t.column}" = v.c, "${t.hash}" = v.h FROM (SELECT unnest($1::text[]) AS k, unnest($2::text[]) AS c, unnest($3::text[]) AS h) v WHERE x."${t.key}" = v.k`,
            ids,
            enc,
            hashes,
          );
        } else {
          await db.$executeRawUnsafe(
            `UPDATE "${t.table}" AS x SET "${t.column}" = v.c FROM (SELECT unnest($1::text[]) AS k, unnest($2::text[]) AS c) v WHERE x."${t.key}" = v.k`,
            ids,
            enc,
          );
        }
        total += rows.length;
      }
      counts[`${t.table}.${t.column}`] = total;
      if (total) log(`  · ${t.table}.${t.column}: ${total} cifrados`);
    }
    counts["cargo_access.companions"] = await encryptCompanionsJson(db);
    log(`cargo_access.companions: ${counts["cargo_access.companions"]}`);
  } finally {
    await db.$executeRawUnsafe(`ALTER TABLE "access_records" ENABLE TRIGGER access_records_guard`);
  }
  return counts;
}

const COMPANION_PLAIN = `jsonb_typeof(companions) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(companions) e WHERE jsonb_typeof(e->'idNumber') = 'string' AND e->>'idNumber' NOT LIKE '${FIELD_PREFIX}%')`;

async function encryptCompanionsJson(db: PrismaClient): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await db.$queryRawUnsafe<{ k: string; v: { idNumber?: unknown }[] }[]>(
      `SELECT id AS k, companions AS v FROM "cargo_access" WHERE ${COMPANION_PLAIN} LIMIT ${BATCH}`,
    );
    if (!rows.length) break;
    await db.$executeRawUnsafe(
      `UPDATE "cargo_access" AS x SET companions = v.c FROM (SELECT unnest($1::text[]) AS k, unnest($2::jsonb[]) AS c) v WHERE x.id = v.k`,
      rows.map((r) => r.k),
      rows.map((r) => JSON.stringify(encryptCompanions(r.v))),
    );
    total += rows.length;
  }
  return total;
}

/** Cuántos valores siguen en texto plano (para verificar y para la alerta de configuración). */
export async function plaintextFieldCount(db: PrismaClient): Promise<number> {
  let n = 0;
  for (const t of TARGETS) {
    const [r] = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT count(*) AS c FROM "${t.table}" WHERE "${t.column}" IS NOT NULL AND "${t.column}" NOT LIKE '${FIELD_PREFIX}%'`);
    n += Number(r?.c ?? 0);
  }
  const [c] = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT count(*) AS c FROM "cargo_access" WHERE ${COMPANION_PLAIN}`);
  return n + Number(c?.c ?? 0);
}

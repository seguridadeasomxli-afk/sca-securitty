import "./helpers";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { findKnownPerson } from "@/lib/access/queries";
import { prisma } from "@/lib/db";
import { anonymizePerson } from "@/lib/privacy/arco";
import { blindIndex, FIELD_PREFIX } from "@/lib/security/field-crypto";
import { ownerClient } from "./helpers";

/** SEC-013 (D-S06, D-S16): datos personales cifrados en reposo, búsqueda exacta por índice ciego. */
let db: pg.Client;
let ineId = "";
const idNumber = `SEC${Date.now()}`;
const phone = "6865550199";
let personId = "";

beforeAll(async () => {
  db = await ownerClient();
  ineId = (await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } })).id;
  const p = await prisma.person.create({ data: { type: "VISITOR", fullName: "Titular Prueba Cifrado", idTypeId: ineId, idNumber, phone } });
  personId = p.id;
});

afterAll(async () => {
  await db.end();
});

describe("cifrado de campos en la base de datos (SEC-013)", () => {
  it("ataque: leer la BD o un respaldo no revela identificación ni teléfono", async () => {
    const { rows } = await db.query(`SELECT "idNumber", "idNumberHash", phone FROM persons WHERE id = $1`, [personId]);
    const r = rows[0]!;
    expect(r.idNumber.startsWith(FIELD_PREFIX)).toBe(true);
    expect(r.phone.startsWith(FIELD_PREFIX)).toBe(true);
    expect(JSON.stringify(r)).not.toContain(idNumber);
    expect(JSON.stringify(r)).not.toContain(phone);
    expect(r.idNumberHash).toBe(blindIndex(idNumber));
  });

  it("no queda ningún valor sensible en texto plano en las tablas cubiertas", async () => {
    const checks: [string, string][] = [
      ["persons", "idNumber"],
      ["persons", "phone"],
      ["employees", "phone"],
      ["driver_profiles", "licenseNumber"],
      ["restricted_entries", "idNumber"],
      ["access_records", "idNumber"],
      ["cargo_access", "licenseNumber"],
      ["pension_stays", "licenseNumber"],
    ];
    for (const [t, c] of checks) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM "${t}" WHERE "${c}" IS NOT NULL AND "${c}" NOT LIKE '${FIELD_PREFIX}%'`);
      expect(rows[0].n, `${t}.${c}`).toBe(0);
    }
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM cargo_access, jsonb_array_elements(companions) e
        WHERE jsonb_typeof(companions) = 'array' AND jsonb_typeof(e->'idNumber') = 'string' AND e->>'idNumber' NOT LIKE '${FIELD_PREFIX}%'`,
    );
    expect(rows[0].n, "cargo_access.companions[].idNumber").toBe(0);
  });

  it("las alertas no copian la identificación completa en details (solo enmascarada)", async () => {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM alerts
        WHERE details ? 'idNumber' AND details->>'idNumber' NOT LIKE '•%' AND details->>'idNumber' NOT LIKE 'ANON-%'`,
    );
    expect(rows[0].n).toBe(0);
  });

  it("la aplicación lee el valor descifrado (también en relaciones incluidas)", async () => {
    const p = await prisma.person.findUniqueOrThrow({ where: { id: personId } });
    expect(p.idNumber).toBe(idNumber);
    expect(p.phone).toBe(phone);
    const r = await prisma.accessRecord.findFirst({ where: { idNumber: { not: null } }, include: { person: true } });
    expect(r?.idNumber?.startsWith(FIELD_PREFIX)).toBe(false);
    if (r?.person?.idNumber) expect(r.person.idNumber.startsWith(FIELD_PREFIX)).toBe(false);
  });

  it("búsqueda exacta por identificación funciona (con guiones/minúsculas); la parcial no (D-S06)", async () => {
    expect((await findKnownPerson(ineId, idNumber.toLowerCase()))?.personId).toBe(personId);
    expect(await prisma.person.count({ where: { idNumber: { contains: idNumber.slice(0, 6) } } })).toBe(0);
    expect(await prisma.person.count({ where: { idNumber: { contains: idNumber } } })).toBe(1);
  });

  it("la unicidad por tipo + número se mantiene sobre el índice ciego", async () => {
    await expect(prisma.person.create({ data: { type: "VISITOR", fullName: "Duplicado", idTypeId: ineId, idNumber: idNumber.toLowerCase() } })).rejects.toThrow();
  });

  it("la anonimización borra el valor cifrado y su índice, también en registros cerrados", async () => {
    const site = await prisma.site.findFirstOrThrow({ where: { code: "MXL" } });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "guardia.mxl1" } });
    const cp = await prisma.checkpoint.findFirstOrThrow({ where: { siteId: site.id } });
    const rec = await prisma.accessRecord.create({
      data: {
        clientId: randomUUID(),
        siteId: site.id,
        personId,
        personType: "VISITOR",
        fullNameSnapshot: "Titular Prueba Cifrado",
        idTypeId: ineId,
        idNumber,
        entryCheckpointId: cp.id,
        entryUserId: user.id,
        entryAt: new Date(Date.now() - 3_600_000),
        exitAt: new Date(),
        status: "CLOSED",
      },
    });
    expect((await db.query(`SELECT "idNumberHash" FROM access_records WHERE id = $1`, [rec.id])).rows[0].idNumberHash).toBe(blindIndex(idNumber));
    await anonymizePerson(personId, { userId: null, reason: "Prueba de seguridad SEC-013", audit: false });
    const { rows } = await db.query(`SELECT "idNumber", "idNumberHash" FROM access_records WHERE id = $1`, [rec.id]);
    expect(rows[0]).toEqual({ idNumber: null, idNumberHash: null });
    const p = (await db.query(`SELECT "idNumber", "idNumberHash", phone FROM persons WHERE id = $1`, [personId])).rows[0];
    expect(p).toEqual({ idNumber: null, idNumberHash: null, phone: null });
  });
});

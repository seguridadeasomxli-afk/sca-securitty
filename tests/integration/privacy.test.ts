import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { registerExit, registerExternalEntry, resolveCheckpoint } from "@/lib/access/service";
import { ANONYMIZED_NAME, anonymizePerson, exportPersonData, PrivacyError } from "@/lib/privacy/arco";
import { runRetention } from "@/lib/privacy/retention";
import { PNG, loadUser } from "./helpers";

let guard: CurrentUser;
let cpId: string;
let siteId: string;

async function visitor(name: string) {
  const ine = await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } });
  const host = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } });
  const badge = await prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type: "VISITOR", deletedAt: null } });
  const r = await registerExternalEntry(guard, {
    clientId: randomUUID(),
    checkpointId: cpId,
    personType: "VISITOR",
    fullName: name,
    idTypeId: ine.id,
    idNumber: `ARCO${Date.now()}${Math.floor(Math.random() * 1000)}`,
    companyName: "Empresa ARCO",
    hostEmployeeId: host.id,
    reasonText: "Prueba",
    authorizedBy: "Anfitrión",
    badgeId: badge.id,
    items: [],
    personPhoto: PNG,
    idPhoto: PNG,
    signature: PNG,
    privacyAccepted: true,
  });
  if (r.status !== "ok") throw new Error("entrada");
  return prisma.accessRecord.findUniqueOrThrow({ where: { id: r.recordId } });
}

beforeAll(async () => {
  guard = await loadUser("guardia.mxl1");
  cpId = guard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(guard, cpId)).siteId;
});

describe("privacidad (LFPDPPP)", () => {
  it("exporta los datos del titular y anonimiza solo cuando ya salió", async () => {
    const rec = await visitor(`Titular Arco ${randomUUID().slice(0, 5)}`);
    const data = await exportPersonData(rec.personId!);
    expect(data.titular.nombre).toBe(rec.fullNameSnapshot);
    expect(data.accesos[0]?.avisoDePrivacidad?.version).toBeTruthy();
    expect(data.evidenciasConservadas.PERSON_PHOTO).toBe(1);

    await expect(anonymizePerson(rec.personId!, { userId: null, reason: "Solicitud de prueba" })).rejects.toBeInstanceOf(PrivacyError);
    await registerExit(guard, { checkpointId: cpId, recordId: rec.id, badgeReturned: true, verifiedItemIds: [], exitNotes: null });

    const r = await anonymizePerson(rec.personId!, { userId: guard.id, reason: "ARCO-0001 cancelación" });
    expect(r.evidences).toBe(3);
    const p = await prisma.person.findUniqueOrThrow({ where: { id: rec.personId! } });
    expect(p.fullName).toBe(ANONYMIZED_NAME);
    expect(p.idNumber).toBeNull();
    const after = await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } });
    expect(after.fullNameSnapshot).toBe(ANONYMIZED_NAME);
    expect(after.companySnapshot).toBe("Empresa ARCO"); // estadística
    expect(await prisma.evidence.count({ where: { entityId: rec.id, purgedAt: null } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "ANONYMIZE", entityId: rec.personId! } })).toBe(1);
  });

  it("no anonimiza a personas de la lista restringida", async () => {
    const r = await prisma.restrictedEntry.findFirstOrThrow({ where: { personId: { not: null }, deletedAt: null } });
    await expect(anonymizePerson(r.personId!, { userId: null, reason: "intento" })).rejects.toThrow(/lista restringida/);
  });

  it("la retención purga identificaciones vencidas y es idempotente", async () => {
    const rec = await visitor(`Retencion ${randomUUID().slice(0, 5)}`);
    // Simula una entrada de hace 400 días (la demo solo tiene 90, así que no compite por el lote).
    // Se fecha mientras está ABIERTO: un registro cerrado ya no se puede modificar (SEC-003).
    const old = new Date(Date.now() - 400 * 86_400_000);
    await prisma.accessRecord.update({ where: { id: rec.id }, data: { entryAt: old } });
    await registerExit(guard, { checkpointId: cpId, recordId: rec.id, badgeReturned: true, verifiedItemIds: [], exitNotes: null });
    await runRetention();
    const left = await prisma.evidence.findMany({ where: { entityId: rec.id, purgedAt: null }, select: { kind: true } });
    expect(left.map((e) => e.kind)).toEqual(["SIGNATURE"]);
    await runRetention();
    expect(await prisma.evidence.count({ where: { entityId: rec.id, purgedAt: null, kind: { in: ["ID_PHOTO", "PERSON_PHOTO"] } } })).toBe(0);
  });
});

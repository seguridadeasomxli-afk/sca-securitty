import "server-only";
import { anonymizeCustomFields, displayCustomFields } from "@/lib/custom-fields/service";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { purgeEvidences } from "@/lib/storage";

export const ANONYMIZED_NAME = "Persona anonimizada";

export class PrivacyError extends Error {}

/**
 * Anonimiza a una persona externa (derecho de cancelación/oposición o retención, D-050):
 * borra nombre, identificación, contacto, fotos, identificaciones y firmas de la persona
 * y de sus registros; conserva fechas, sitios, tipo y empresa para la estadística.
 * No procede si la persona está dentro del sitio o en la lista restringida vigente.
 * La bitácora de auditoría es inmutable y no se altera (obligación legal de conservación).
 */
export async function anonymizePerson(personId: string, opts: { userId: string | null; reason: string; audit?: boolean }): Promise<{ records: number; evidences: number }> {
  const person = await prisma.person.findUnique({ where: { id: personId }, include: { driver: true } });
  if (!person) throw new PrivacyError("La persona no existe.");
  if (person.anonymizedAt) throw new PrivacyError("La persona ya fue anonimizada.");
  if (await prisma.accessRecord.count({ where: { personId, status: "OPEN" } })) throw new PrivacyError("La persona está dentro del sitio: registra primero su salida.");
  if (await prisma.restrictedEntry.count({ where: { personId, deletedAt: null } })) {
    throw new PrivacyError("La persona está en la lista restringida vigente; la seguridad de las instalaciones justifica conservar sus datos.");
  }
  const records = await prisma.accessRecord.findMany({ where: { personId }, select: { id: true } });
  const recordIds = records.map((r) => r.id);
  const evidences = await prisma.evidence.findMany({
    where: {
      purgedAt: null,
      OR: [
        { entityType: "AccessRecord", entityId: { in: recordIds }, kind: { in: ["PERSON_PHOTO", "ID_PHOTO", "SIGNATURE", "DOCUMENT"] } },
        { entityType: "Person", entityId: personId },
      ],
    },
    select: { id: true },
  });
  const purged = await purgeEvidences(evidences.map((e) => e.id));
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.person.update({
      where: { id: personId },
      data: { fullName: ANONYMIZED_NAME, idTypeId: null, idNumber: null, phone: null, email: null, notes: null, anonymizedAt: now },
    });
    if (person.driver) await tx.driverProfile.update({ where: { personId }, data: { licenseNumber: `ANON-${personId}` } });
    await tx.document.updateMany({ where: { personId, deletedAt: null }, data: { number: null, notes: null, deletedAt: now } });
    await tx.accessRecord.updateMany({
      where: { id: { in: recordIds } },
      data: { fullNameSnapshot: ANONYMIZED_NAME, idNumber: null, notes: null, exitNotes: null },
    });
    await anonymizeCustomFields(tx, "ACCESS_RECORD", recordIds);
    const cargo = await tx.cargoAccess.findMany({ where: { driverPersonId: personId }, select: { id: true } });
    await anonymizeCustomFields(tx, "CARGO_ACCESS", cargo.map((c) => c.id));
    // Patio pensión (D-064): nombre y licencia del operador
    await tx.pensionStay.updateMany({ where: { driverPersonId: personId }, data: { driverName: ANONYMIZED_NAME, licenseNumber: null, notes: null } });
    await tx.visit.updateMany({ where: { personId }, data: { visitorName: ANONYMIZED_NAME, visitorEmail: null, notes: null } });
    if (opts.audit !== false) {
      await writeAudit(
        { userId: opts.userId, action: "ANONYMIZE", entityType: "Person", entityId: personId, after: { reason: opts.reason, records: recordIds.length, evidences: purged } },
        tx,
      );
    }
  });
  return { records: recordIds.length, evidences: purged };
}

/** Datos personales de una persona para entregar por solicitud de acceso (ARCO). */
export async function exportPersonData(personId: string) {
  const p = await prisma.person.findUnique({
    where: { id: personId },
    include: {
      company: { select: { legalName: true } },
      idType: { select: { name: true } },
      driver: true,
      documents: { where: { deletedAt: null }, select: { type: true, number: true, issuedAt: true, expiresAt: true } },
      vehicles: { select: { plate: true, make: true, model: true, color: true } },
      visits: { select: { scheduledStart: true, scheduledEnd: true, status: true, site: { select: { name: true } } } },
      accessRecords: {
        orderBy: { entryAt: "desc" },
        select: {
          entryAt: true,
          exitAt: true,
          status: true,
          personType: true,
          companySnapshot: true,
          privacyAcceptedAt: true,
          privacyNoticeVersion: true,
          site: { select: { name: true, timezone: true } },
          entryCheckpoint: { select: { name: true } },
          hostEmployee: { select: { fullName: true } },
          badge: { select: { folio: true } },
          reason: { select: { name: true } },
          customFields: true,
        },
      },
    },
  });
  if (!p) throw new PrivacyError("La persona no existe.");
  const evidences = await prisma.evidence.groupBy({
    by: ["kind"],
    where: { purgedAt: null, entityType: "AccessRecord", entityId: { in: (await prisma.accessRecord.findMany({ where: { personId }, select: { id: true } })).map((r) => r.id) } },
    _count: true,
  });
  // ARCO (acceso): el titular recibe sus campos adicionales completos, incluidos los cifrados.
  const extra = await Promise.all(p.accessRecords.map((r) => displayCustomFields("ACCESS_RECORD", r.customFields, { reveal: true })));
  return {
    generadoEn: new Date().toISOString(),
    responsable: "Área de Seguridad Patrimonial (conforme a la LFPDPPP)",
    titular: {
      nombre: p.fullName,
      tipo: p.type,
      empresa: p.company?.legalName ?? null,
      identificacion: p.idType ? { tipo: p.idType.name, numero: p.idNumber } : null,
      telefono: p.phone,
      correo: p.email,
      accesoVigente: p.accessValidFrom || p.accessValidUntil ? { desde: p.accessValidFrom, hasta: p.accessValidUntil } : null,
      licencia: p.driver ? { numero: p.driver.licenseNumber, tipo: p.driver.licenseType, vence: p.driver.licenseExpiresAt } : null,
      anonimizado: p.anonymizedAt,
    },
    documentos: p.documents,
    vehiculos: p.vehicles,
    citas: p.visits.map((v) => ({ sitio: v.site.name, inicio: v.scheduledStart, fin: v.scheduledEnd, estatus: v.status })),
    accesos: p.accessRecords.map((r, i) => ({
      sitio: r.site.name,
      zonaHoraria: r.site.timezone,
      caseta: r.entryCheckpoint.name,
      entrada: r.entryAt,
      salida: r.exitAt,
      estatus: r.status,
      tipo: r.personType,
      empresa: r.companySnapshot,
      anfitrion: r.hostEmployee?.fullName ?? null,
      gafete: r.badge?.folio ?? null,
      motivo: r.reason?.name ?? null,
      datosAdicionales: Object.fromEntries((extra[i] ?? []).map((f) => [f.label, f.value])),
      avisoDePrivacidad: r.privacyAcceptedAt ? { aceptado: r.privacyAcceptedAt, version: r.privacyNoticeVersion } : null,
    })),
    evidenciasConservadas: Object.fromEntries(evidences.map((e) => [e.kind, e._count])),
    nota: "Las fotografías, identificaciones y firmas se entregan a solicitud en las oficinas de Seguridad; aquí se indica cuántas se conservan.",
  };
}

import "server-only";
import { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { purgeEvidences } from "@/lib/storage";
import { anonymizePerson, ANONYMIZED_NAME } from "./arco";
import { anonymizeCustomFields } from "@/lib/custom-fields/service";

const BATCH = 500;
const DAY = 86_400_000;

export interface RetentionResult {
  idPhotos: number;
  personPhotos: number;
  anonymizedRecords: number;
  anonymizedPersons: number;
}

/** Ids de evidencias de registros de acceso que cumplen la condición SQL (por lotes). */
async function evidenceIds(kind: "ID_PHOTO" | "PERSON_PHOTO" | "SIGNATURE" | null, cond: Prisma.Sql): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT e.id FROM evidences e JOIN access_records r ON r.id = e."entityId"
    WHERE e."entityType" = 'AccessRecord' AND e."purgedAt" IS NULL
      ${kind ? Prisma.sql`AND e.kind = ${kind}::"EvidenceKind"` : Prisma.empty}
      AND ${cond}
    LIMIT ${BATCH}`;
  return rows.map((r) => r.id);
}

/**
 * Política de retención LFPDPPP (D-049), configurable en Configuración global:
 * - fotos de identificación de externos después de N días;
 * - fotos de visitantes ocasionales después de N días (los que tienen acceso vigente las conservan);
 * - registros de acceso con más de N años: se anonimizan (nombre, identificación, firma y fotos)
 *   conservando fechas, sitio, tipo y empresa para la estadística.
 * Corre por lotes; se llama cada hora y es idempotente. Una entrada de auditoría por corrida con efectos.
 */
export async function runRetention(now = new Date()): Promise<RetentionResult> {
  const s = await getSettings();
  const idDays = Number(s["retention.visitorIdPhotoDays"]);
  const photoDays = Number(s["retention.visitorPhotoDays"]);
  const years = Number(s["retention.accessRecordYears"]);
  const result: RetentionResult = { idPhotos: 0, personPhotos: 0, anonymizedRecords: 0, anonymizedPersons: 0 };

  if (idDays > 0) {
    const cutoff = new Date(now.getTime() - idDays * DAY);
    const ids = await evidenceIds("ID_PHOTO", Prisma.sql`r."personType" <> 'EMPLOYEE' AND r."entryAt" < ${cutoff} AND r.status <> 'OPEN'`);
    result.idPhotos = await purgeEvidences(ids);
  }

  if (photoDays > 0) {
    const cutoff = new Date(now.getTime() - photoDays * DAY);
    const ids = await evidenceIds(
      "PERSON_PHOTO",
      Prisma.sql`r."personType" = 'VISITOR' AND r."entryAt" < ${cutoff} AND r.status <> 'OPEN'
        AND NOT EXISTS (SELECT 1 FROM persons p WHERE p.id = r."personId" AND p."accessValidUntil" >= ${now})`,
    );
    result.personPhotos = await purgeEvidences(ids);
  }

  // Anonimización por antigüedad
  const cutoff = new Date(now.getTime() - years * 365 * DAY);
  const old = await prisma.accessRecord.findMany({
    where: { entryAt: { lt: cutoff }, status: { not: "OPEN" }, fullNameSnapshot: { not: ANONYMIZED_NAME } },
    select: { id: true },
    take: BATCH,
  });
  if (old.length) {
    const ids = old.map((r) => r.id);
    await purgeEvidences(await evidenceIds(null, Prisma.sql`r.id IN (${Prisma.join(ids)})`));
    const upd = await prisma.accessRecord.updateMany({
      where: { id: { in: ids } },
      data: { fullNameSnapshot: ANONYMIZED_NAME, idNumber: null, notes: null, exitNotes: null, authorizedBy: null, reasonText: null },
    });
    await anonymizeCustomFields(prisma, "ACCESS_RECORD", ids);
    result.anonymizedRecords = upd.count;
  }
  // Personas externas sin accesos dentro del plazo ni acceso vigente
  const persons = await prisma.person.findMany({
    where: {
      anonymizedAt: null,
      createdAt: { lt: cutoff },
      OR: [{ accessValidUntil: null }, { accessValidUntil: { lt: now } }],
      accessRecords: { none: { entryAt: { gte: cutoff } } },
      pensionStays: { none: { arrivedAt: { gte: cutoff } } },
      restricted: { none: { deletedAt: null } },
    },
    select: { id: true },
    take: 100,
  });
  for (const p of persons) {
    await anonymizePerson(p.id, { userId: null, reason: `Retención: sin accesos en ${years} años`, audit: false });
    result.anonymizedPersons++;
  }

  if (Object.values(result).some((n) => n > 0)) {
    await writeAudit({ userId: null, action: "PURGE", entityType: "Retention", after: { ...result, settings: { idDays, photoDays, years } } });
  }
  return result;
}

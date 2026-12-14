import "server-only";
import { prisma } from "@/lib/db";
import { latestEvidenceUrls } from "@/lib/storage";

export interface MusterRow {
  checkId: string;
  recordId: string;
  status: "PENDING" | "PRESENT" | "MISSING";
  name: string;
  personType: string;
  company: string | null;
  host: string | null;
  badge: string | null;
  entryAt: string;
  entryCheckpoint: string;
  exitedAt: string | null;
  checkedAt: string | null;
  checkedBy: string | null;
  photoUrl: string | null;
}

/** Evacuación con su lista (para pantalla, impresión y PDF). */
export async function musterDetail(musterId: string, opts: { photos?: boolean } = {}) {
  const m = await prisma.musterEvent.findUnique({
    where: { id: musterId },
    include: {
      site: true,
      startedBy: { select: { name: true } },
      checks: {
        include: {
          checkedBy: { select: { name: true } },
          accessRecord: {
            select: {
              id: true,
              fullNameSnapshot: true,
              personType: true,
              companySnapshot: true,
              entryAt: true,
              exitAt: true,
              status: true,
              hostEmployee: { select: { fullName: true } },
              badge: { select: { folio: true } },
              entryCheckpoint: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  if (!m) return null;
  const photos = opts.photos ? await latestEvidenceUrls("AccessRecord", m.checks.map((c) => c.accessRecordId)) : new Map();
  const rows: MusterRow[] = m.checks
    .map((c) => ({
      checkId: c.id,
      recordId: c.accessRecordId,
      status: c.status,
      name: c.accessRecord.fullNameSnapshot,
      personType: c.accessRecord.personType,
      company: c.accessRecord.companySnapshot,
      host: c.accessRecord.hostEmployee?.fullName ?? null,
      badge: c.accessRecord.badge?.folio ?? null,
      entryAt: c.accessRecord.entryAt.toISOString(),
      entryCheckpoint: c.accessRecord.entryCheckpoint.name,
      // Salió por caseta después de iniciar la evacuación
      exitedAt: c.accessRecord.status === "CLOSED" && c.accessRecord.exitAt && c.accessRecord.exitAt >= m.startedAt ? c.accessRecord.exitAt.toISOString() : null,
      checkedAt: c.checkedAt?.toISOString() ?? null,
      checkedBy: c.checkedBy?.name ?? null,
      photoUrl: photos.get(c.accessRecordId)?.PERSON_PHOTO ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  const lateEntries = m.closedAt
    ? 0
    : await prisma.accessRecord.count({
        where: { siteId: m.siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null, musterChecks: { none: { musterId } } },
      });
  const counts = {
    total: rows.length,
    present: rows.filter((r) => r.status === "PRESENT").length,
    missing: rows.filter((r) => r.status === "MISSING").length,
    exited: rows.filter((r) => r.status === "PENDING" && r.exitedAt).length,
    pending: rows.filter((r) => r.status === "PENDING" && !r.exitedAt).length,
  };
  return {
    id: m.id,
    site: { id: m.site.id, name: m.site.name, timezone: m.site.timezone },
    startedAt: m.startedAt.toISOString(),
    startedBy: m.startedBy.name,
    closedAt: m.closedAt?.toISOString() ?? null,
    notes: m.notes,
    rows,
    counts,
    lateEntries,
  };
}
export type MusterDetail = NonNullable<Awaited<ReturnType<typeof musterDetail>>>;

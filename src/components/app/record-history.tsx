import { prisma } from "@/lib/db";
import { AUDIT_ACTION, label } from "@/lib/labels";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";

/**
 * Últimos movimientos de auditoría de un registro. Sin `timezone` se muestra en el horario
 * corporativo; los registros ligados a un sitio pasan la zona del sitio.
 */
export async function RecordHistory({
  entityType,
  entityId,
  timezone = DEFAULT_TIMEZONE,
}: {
  entityType: string;
  entityId: string;
  timezone?: string;
}) {
  const rows = await prisma.auditLog.findMany({
    where: { entityType, entityId },
    orderBy: { id: "desc" },
    take: 15,
    include: { user: { select: { name: true } } },
  });
  if (!rows.length) return <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>;
  return (
    <ol className="space-y-3 text-sm">
      {rows.map((r) => (
        <li key={r.id.toString()} className="border-l-2 border-primary/40 pl-3">
          <p className="font-medium">{label(AUDIT_ACTION, r.action)}</p>
          <p className="text-xs text-muted-foreground">
            {formatSiteDateTime(r.at, timezone)} · {r.user?.name ?? "Sistema"}
          </p>
          {r.action === "UPDATE" && r.after && typeof r.after === "object" && (
            <p className="mt-1 text-xs text-muted-foreground">Campos: {Object.keys(r.after as object).filter((k) => k !== "updatedAt").join(", ") || "—"}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

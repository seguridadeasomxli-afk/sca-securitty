"use server";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { siteAllowed } from "@/lib/security/anomalies";

/** Reemite el gafete firmado: sube la versión y el gafete anterior deja de valer (SEC-023). */
export async function reissueBadgeAction(employeeId: string): Promise<void> {
  const user = await requirePermission("catalogs.manage");
  await requireRecentAuth(user, `/gafetes/${encodeURIComponent(employeeId)}`);
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null } });
  if (!emp || !(await siteAllowed(user, emp.siteId, "badge"))) redirect("/catalogos/empleados");
  await prisma.$transaction(async (tx) => {
    const after = await tx.employee.update({
      where: { id: emp.id },
      data: { badgeVersion: { increment: 1 }, badgeIssuedAt: new Date() },
      select: { badgeVersion: true, badgeIssuedAt: true },
    });
    await writeAudit(
      { userId: user.id, action: "BADGE_REISSUE", entityType: "Employee", entityId: emp.id, before: { badgeVersion: emp.badgeVersion }, after },
      tx,
    );
  });
  redirect(`/gafetes/${encodeURIComponent(emp.id)}?reemitido=1`);
}

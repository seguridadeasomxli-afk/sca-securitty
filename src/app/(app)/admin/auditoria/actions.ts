"use server";

import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/** Marca una alerta de seguridad como atendida (quién y cuándo quedan registrados). El Auditor
 * (solo lectura) las ve pero no las atiende. */
export async function acknowledgeSecurityAlertAction(formData: FormData) {
  const user = await requirePermission("alerts.manage");
  const id = String(formData.get("id") ?? "");
  const upd = await prisma.securityAlert.updateMany({ where: { id, acknowledgedAt: null }, data: { acknowledgedAt: new Date(), acknowledgedById: user.id } });
  if (upd.count) await writeAudit({ userId: user.id, action: "ACKNOWLEDGE", entityType: "SecurityAlert", entityId: id });
  redirect("/admin/auditoria#alertas-seguridad");
}

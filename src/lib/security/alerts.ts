import "server-only";
import type { AlertSeverity, Prisma, SecurityAlertType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendMailInBackground } from "@/lib/mail";
import { getSettings } from "@/lib/settings";
import { writeAudit } from "@/lib/audit";
import { log } from "@/lib/log";

export interface SecurityAlertInput {
  type: SecurityAlertType;
  severity: AlertSeverity;
  title: string;
  details?: Record<string, unknown>;
  /** Si ya hay una alerta abierta con esta llave, no se crea otra. */
  dedupeKey?: string;
}

/**
 * Alerta de seguridad de la plataforma (§14): se guarda, se audita y se avisa de inmediato
 * a los superadministradores y a `alerts.emailRecipients`. Nunca lanza: una falla al alertar
 * no debe tumbar la operación que la originó.
 */
export async function raiseSecurityAlert(input: SecurityAlertInput): Promise<string | null> {
  try {
    if (input.dedupeKey) {
      const open = await prisma.securityAlert.findFirst({ where: { dedupeKey: input.dedupeKey, acknowledgedAt: null }, select: { id: true } });
      if (open) return open.id;
    }
    const alert = await prisma.securityAlert.create({
      data: { type: input.type, severity: input.severity, title: input.title, details: (input.details ?? {}) as Prisma.InputJsonValue, dedupeKey: input.dedupeKey ?? null },
    });
    await writeAudit({ userId: null, action: "SECURITY_ALERT", entityType: "SecurityAlert", entityId: alert.id, after: { type: input.type, severity: input.severity, title: input.title } });
    const [settings, admins] = await Promise.all([
      getSettings(),
      prisma.user.findMany({ where: { active: true, deletedAt: null, role: { key: "SUPERADMIN" } }, select: { id: true, email: true } }),
    ]);
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((u) => ({ userId: u.id, title: `Seguridad · ${input.title}`, body: input.title, link: "/admin/auditoria#alertas-seguridad" })),
      });
    }
    const extra = settings["alerts.emailRecipients"].split(",").map((e) => e.trim()).filter(Boolean);
    const to = [...new Set([...admins.map((u) => u.email), ...extra])].filter(Boolean);
    if (to.length) {
      sendMailInBackground({
        to: to.join(","),
        subject: `[SCA] Alerta de seguridad (${input.severity}): ${input.title}`,
        text: `${input.title}\n\nTipo: ${input.type}\nSeveridad: ${input.severity}\n\nRevísela en Auditoría › Alertas de seguridad.`,
      });
    }
    await prisma.securityAlert.update({ where: { id: alert.id }, data: { notifiedAt: new Date() } });
    return alert.id;
  } catch (e) {
    log.error("security.alert_failed", { type: input.type, err: e });
    return null;
  }
}

"use server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { canAccessSite } from "@/lib/rbac/scope";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import { publicJwkSchema } from "./devices";
import { ForbiddenError } from "./errors";
import { requireRecentAuth } from "./reauth";
import { getCurrentUser, requirePermission, requireSessionUser } from "./session";
import { revokeDeviceSessions } from "./sessions";

export type DeviceActionResult = { ok: true; deviceId?: string; message: string } | { ok: false; error: string };

const enrollSchema = z.object({
  checkpointId: z.string().min(1).max(40),
  name: z.string().trim().min(3, "Escribe un nombre para la tableta.").max(80),
  publicKey: publicJwkSchema,
});

async function guarded<T extends DeviceActionResult>(fn: () => Promise<T>): Promise<DeviceActionResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    throw e;
  }
}

/**
 * Registra la tableta en la que se ejecuta (SEC-005, D-S15). Lo hace un supervisor con
 * sesión completa (con su segundo factor) físicamente en la caseta: esa es la aprobación.
 * El navegador generó el par de llaves; aquí solo llega la pública.
 */
export async function enrollDeviceAction(input: unknown): Promise<DeviceActionResult> {
  return guarded(async () => {
    const user = await requirePermission("devices.manage");
    const p = enrollSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos inválidos." };
    const cp = await prisma.checkpoint.findFirst({ where: { id: p.data.checkpointId, deletedAt: null, active: true }, select: { id: true, siteId: true, name: true } });
    if (!cp || !canAccessSite(user, cp.siteId)) return { ok: false, error: "Caseta no encontrada o fuera de tu alcance." };
    const device = await prisma.$transaction(async (tx) => {
      const d = await tx.device.create({
        data: {
          checkpointId: cp.id,
          type: "TABLET",
          name: p.data.name,
          identifier: `REG-${randomBytes(6).toString("hex").toUpperCase()}`,
          publicKey: p.data.publicKey as Prisma.InputJsonValue,
          enrolledAt: new Date(),
          enrolledById: user.id,
        },
      });
      await writeAudit({ userId: user.id, action: "DEVICE_ENROLL", entityType: "Device", entityId: d.id, after: { name: d.name, checkpoint: cp.name, siteId: cp.siteId } }, tx);
      return d;
    });
    return { ok: true, deviceId: device.id, message: `Tableta «${device.name}» registrada en ${cp.name}.` };
  });
}

/** Revoca una tableta: sus sesiones se cierran y deja de poder sincronizar. */
export async function revokeDeviceAction(formData: FormData): Promise<DeviceActionResult> {
  return guarded(async () => {
    const user = await requirePermission("devices.manage");
    await requireRecentAuth(user);
    const id = String(formData.get("id") ?? "");
    const reason = String(formData.get("reason") ?? "").trim().slice(0, 200) || "Sin motivo";
    const d = await prisma.device.findFirst({ where: { id, enrolledAt: { not: null } }, include: { checkpoint: { select: { siteId: true, name: true } } } });
    if (!d || !canAccessSite(user, d.checkpoint.siteId)) return { ok: false, error: "Tableta no encontrada." };
    if (d.revokedAt) return { ok: true, message: "La tableta ya estaba revocada." };
    await prisma.$transaction(async (tx) => {
      await tx.device.update({ where: { id }, data: { revokedAt: new Date(), revokedById: user.id, revokedReason: reason } });
      await writeAudit({ userId: user.id, action: "DEVICE_REVOKE", entityType: "Device", entityId: id, after: { name: d.name, checkpoint: d.checkpoint.name, reason } }, tx);
    });
    const sessions = await revokeDeviceSessions(id);
    await raiseSecurityAlert({
      type: "DEVICE_REVOKED",
      severity: "MEDIUM",
      title: `Tableta revocada: ${d.name} (${d.checkpoint.name})`,
      details: { deviceId: id, by: user.username, reason, sessionsClosed: sessions },
    });
    return { ok: true, message: `Tableta revocada; ${sessions} sesión(es) cerrada(s).` };
  });
}

/** Estado de la tableta guardada en este navegador (para la pantalla de registro). */
export async function deviceStatusAction(deviceId: string): Promise<{ status: "active" | "revoked" | "unknown"; name?: string; checkpoint?: string }> {
  const user = (await getCurrentUser()) ?? (await requireSessionUser());
  if (!deviceId || deviceId.length > 40) return { status: "unknown" };
  const d = await prisma.device.findFirst({ where: { id: deviceId, enrolledAt: { not: null } }, include: { checkpoint: { select: { name: true, siteId: true } } } });
  if (!d || !canAccessSite(user, d.checkpoint.siteId)) return { status: "unknown" };
  return { status: d.revokedAt || d.deletedAt || !d.active ? "revoked" : "active", name: d.name, checkpoint: d.checkpoint.name };
}

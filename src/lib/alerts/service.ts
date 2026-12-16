import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AccessError } from "@/lib/access/service";
import { siteAllowed } from "@/lib/security/anomalies";

async function loadAlert(user: CurrentUser, id: string) {
  const alert = await prisma.alert.findUnique({ where: { id } });
  if (!alert || !(await siteAllowed(user, alert.siteId, "alert-action"))) throw new AccessError("La alerta no existe o no pertenece a tus sitios.");
  return alert;
}

/** «En atención»: queda registrado quién la tomó y cuándo. */
export async function acknowledgeAlert(user: CurrentUser, id: string) {
  const alert = await loadAlert(user, id);
  if (alert.status !== "OPEN") return { message: "La alerta ya estaba en atención o resuelta." };
  await prisma.$transaction(async (tx) => {
    const upd = await tx.alert.updateMany({ where: { id, status: "OPEN" }, data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date(), acknowledgedById: user.id } });
    if (upd.count) await writeAudit({ userId: user.id, action: "ALERT_ACK", entityType: "Alert", entityId: id, before: { status: "OPEN" }, after: { status: "ACKNOWLEDGED" } }, tx);
  });
  return { message: "Alerta en atención." };
}

/** Resolución con texto obligatorio. */
export async function resolveAlert(user: CurrentUser, id: string, resolution: string) {
  if (resolution.trim().length < 5) throw new AccessError("Describe cómo se resolvió (mínimo 5 caracteres).");
  const alert = await loadAlert(user, id);
  if (alert.status === "RESOLVED") return { message: "La alerta ya estaba resuelta." };
  // Una salida bloqueada se resuelve al liberarla, no cerrando la alerta
  if (alert.cargoAccessId && (alert.type === "SEAL_MISMATCH" || alert.type === "INSPECTION_REJECTED")) {
    const ca = await prisma.cargoAccess.findUnique({ where: { id: alert.cargoAccessId }, select: { status: true } });
    if (ca?.status === "EXIT_BLOCKED") throw new AccessError("La unidad sigue con salida bloqueada: usa «Liberar salida» o mantén la alerta abierta.");
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.alert.update({
      where: { id },
      data: {
        status: "RESOLVED",
        resolvedAt: now,
        resolvedById: user.id,
        resolution: resolution.trim(),
        ...(alert.acknowledgedAt ? {} : { acknowledgedAt: now, acknowledgedById: user.id }),
      },
    });
    await writeAudit({ userId: user.id, action: "ALERT_RESOLVED", entityType: "Alert", entityId: id, before: { status: alert.status }, after: { status: "RESOLVED", resolution: resolution.trim() } }, tx);
  });
  return { message: "Alerta resuelta." };
}

/**
 * Liberación remota de una salida bloqueada (D-031): el supervisor revisa la alerta y
 * autoriza; la caseta registra la salida sin pedir credenciales en el siguiente intento.
 */
export async function releaseCargoRemotely(user: CurrentUser, alertId: string, justification: string) {
  if (!user.permissions.has("seal.release")) throw new AccessError("No tienes permiso para liberar salidas bloqueadas.");
  const alert = await loadAlert(user, alertId);
  if (!alert.cargoAccessId) throw new AccessError("Esta alerta no corresponde a una unidad de carga.");
  const ca = await prisma.cargoAccess.findUnique({ where: { id: alert.cargoAccessId } });
  if (!ca || ca.status !== "EXIT_BLOCKED") throw new AccessError("La unidad ya no tiene la salida bloqueada.");
  if (ca.releaseAuthorizationId) return { message: "La salida ya estaba liberada; la caseta puede registrarla." };
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const auth = await tx.exceptionAuthorization.create({
      data: { siteId: ca.siteId, type: "SEAL_RELEASE", entityType: "CargoAccess", entityId: ca.id, justification: justification.trim(), requestedById: user.id, grantedById: user.id },
    });
    await tx.cargoAccess.update({ where: { id: ca.id }, data: { releaseAuthorizationId: auth.id } });
    await tx.alert.updateMany({
      where: { cargoAccessId: ca.id, status: "OPEN", type: { in: ["SEAL_MISMATCH", "INSPECTION_REJECTED"] } },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: user.id },
    });
    await writeAudit(
      { userId: user.id, action: "EXIT_RELEASE_REMOTE", entityType: "CargoAccess", entityId: ca.id, after: { authorizationId: auth.id, alertId, justification: justification.trim() } },
      tx,
    );
  });
  return { message: `Salida del tracto ${ca.tractorEconomic ?? ca.tractorPlate} liberada. La caseta ya puede registrarla.` };
}

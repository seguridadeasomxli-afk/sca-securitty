import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { AccessError, OPEN_STATUSES, TX_OPTIONS, uniqueViolation } from "@/lib/access/service";
import { assertSiteActions } from "@/lib/modules/guards";
import { siteAllowed } from "@/lib/security/anomalies";
import { ACTIVE_CALL } from "./service";
import type { DockCallCancelInput, DockCallChangeInput, DockCallRequestInput } from "./schemas";

export type DockCallResult = { status: "ok"; dockCallId: string; message: string } | { status: "confirm"; warnings: string[] };

/** Llamadas que Embarques todavía puede cambiar o cancelar: la unidad no ha salido del patio pensión. */
const CHANGEABLE = ["PENDING", "NOTIFIED"] as const;

function unitLabel(s: { tractorEconomic: string | null; trailerEconomic: string | null }): string {
  return s.tractorEconomic ? `tracto ${s.tractorEconomic}` : `remolque ${s.trailerEconomic ?? ""}`.trim();
}

/** Avisos de andén ocupado (unidad en andén) o ya llamado, para pedir confirmación a Embarques. */
async function dockWarnings(siteId: string, dockId: string, exceptCallId?: string): Promise<string[]> {
  const [cargo, calls] = await Promise.all([
    prisma.cargoAccess.findFirst({ where: { siteId, dockId, dockReleasedAt: null, status: { in: [...OPEN_STATUSES] }, deletedAt: null }, select: { tractorEconomic: true } }),
    prisma.dockCall.findMany({
      where: { siteId, dockId, status: { in: [...ACTIVE_CALL] }, ...(exceptCallId ? { id: { not: exceptCallId } } : {}) },
      include: { pensionStay: { select: { tractorEconomic: true, trailerEconomic: true } } },
    }),
  ]);
  return [
    ...(cargo ? [`El andén está ocupado por el tracto ${cargo.tractorEconomic ?? ""}.`.replace("  ", " ")] : []),
    ...calls.map((c) => `El andén ya tiene una llamada para el ${unitLabel(c.pensionStay)}.`),
  ];
}

async function siteDock(siteId: string, dockId: string) {
  const dock = await prisma.dock.findFirst({ where: { id: dockId, siteId, active: true, deletedAt: null } });
  if (!dock) throw new AccessError("El andén no existe en este sitio.");
  return dock;
}

/** Busca la llamada y valida sitio y módulo; un id de otro sitio responde como inexistente. */
async function loadCall(user: CurrentUser, dockCallId: string) {
  const call = await prisma.dockCall.findUnique({ where: { id: dockCallId }, include: { pensionStay: true, dock: true } });
  if (!call || !(await siteAllowed(user, call.siteId, "dock_call"))) throw new AccessError("No se encontró la llamada.");
  await assertSiteActions(user, call.siteId, "dock_calls.request");
  return call;
}

async function setCallStatus(tx: Tx, id: string, from: readonly string[], data: Parameters<Tx["dockCall"]["updateMany"]>[0]["data"]) {
  const upd = await tx.dockCall.updateMany({ where: { id, status: { in: [...from] } as never }, data });
  if (upd.count !== 1) throw new AccessError("La llamada cambió mientras tanto (la unidad ya salió o se canceló). Actualiza la pantalla.");
}

/** Embarques llama a andén una unidad del patio pensión. */
export async function requestDockCall(user: CurrentUser, input: DockCallRequestInput): Promise<DockCallResult> {
  const stay = await prisma.pensionStay.findUnique({ where: { id: input.pensionStayId } });
  if (!stay || !(await siteAllowed(user, stay.siteId, "pension_stay"))) throw new AccessError("No se encontró la unidad en el patio pensión.");
  await assertSiteActions(user, stay.siteId, ["dock_calls.view", "dock_calls.request"]);
  if (stay.status !== "IN_PENSION") throw new AccessError(stay.status === "CALLED" ? "La unidad ya tiene una llamada a andén." : "La unidad ya no está en el patio pensión.");
  const dock = await siteDock(stay.siteId, input.dockId);
  if (!input.confirmBusy) {
    const warnings = await dockWarnings(stay.siteId, dock.id);
    if (warnings.length) return { status: "confirm", warnings };
  }
  const now = new Date();
  try {
    const call = await prisma.$transaction(async (tx) => {
      const upd = await tx.pensionStay.updateMany({ where: { id: stay.id, status: "IN_PENSION" }, data: { status: "CALLED" } });
      if (upd.count !== 1) throw new AccessError("La unidad ya tiene una llamada a andén.");
      const c = await tx.dockCall.create({
        data: { siteId: stay.siteId, pensionStayId: stay.id, dockId: dock.id, priority: input.priority, note: input.note?.trim() || null, requestedAt: now, requestedById: user.id },
      });
      await writeAudit(
        { userId: user.id, action: "DOCK_CALL_REQUEST", entityType: "DockCall", entityId: c.id, after: { pensionStayId: stay.id, dock: dock.code, priority: input.priority, note: c.note, busyConfirmed: input.confirmBusy } },
        tx,
      );
      return c;
    }, TX_OPTIONS);
    return { status: "ok", dockCallId: call.id, message: `${unitLabel(stay)} llamado a ${dock.name}${input.priority === "URGENT" ? " (urgente)" : ""}.` };
  } catch (e) {
    if (uniqueViolation(e)) throw new AccessError("La unidad ya tiene una llamada a andén.");
    throw e;
  }
}

/** Cambiar andén, prioridad o nota mientras la unidad no salga del patio pensión. Un cambio de andén obliga a avisar de nuevo. */
export async function changeDockCall(user: CurrentUser, input: DockCallChangeInput): Promise<DockCallResult> {
  const call = await loadCall(user, input.dockCallId);
  if (!(CHANGEABLE as readonly string[]).includes(call.status)) throw new AccessError("La unidad ya salió del patio pensión: la llamada no se puede cambiar.");
  const dock = await siteDock(call.siteId, input.dockId);
  const dockChanged = dock.id !== call.dockId;
  if (dockChanged && !input.confirmBusy) {
    const warnings = await dockWarnings(call.siteId, dock.id, call.id);
    if (warnings.length) return { status: "confirm", warnings };
  }
  await prisma.$transaction(async (tx) => {
    await setCallStatus(tx, call.id, CHANGEABLE, {
      dockId: dock.id,
      priority: input.priority,
      note: input.note?.trim() || null,
      ...(dockChanged ? { status: "PENDING", notifiedAt: null, notifiedById: null, notifyAlertAt: null } : {}),
    });
    await writeAudit(
      {
        userId: user.id,
        action: "DOCK_CALL_CHANGE",
        entityType: "DockCall",
        entityId: call.id,
        before: { dock: call.dock.code, priority: call.priority, note: call.note, status: call.status },
        after: { dock: dock.code, priority: input.priority, note: input.note?.trim() || null, renotify: dockChanged },
      },
      tx,
    );
  }, TX_OPTIONS);
  return { status: "ok", dockCallId: call.id, message: dockChanged ? `Llamada cambiada a ${dock.name}: la caseta del patio pensión debe avisar de nuevo.` : "Llamada actualizada." };
}

/** Cancelar la llamada; la unidad vuelve a quedar en espera. */
export async function cancelDockCall(user: CurrentUser, input: DockCallCancelInput): Promise<{ message: string }> {
  const call = await loadCall(user, input.dockCallId);
  if (!(CHANGEABLE as readonly string[]).includes(call.status)) throw new AccessError("La unidad ya salió del patio pensión: la llamada no se puede cancelar.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await setCallStatus(tx, call.id, CHANGEABLE, { status: "CANCELLED", cancelledAt: now, cancelledById: user.id, cancelReason: input.reason });
    await tx.pensionStay.updateMany({ where: { id: call.pensionStayId, status: "CALLED" }, data: { status: "IN_PENSION" } });
    await writeAudit({ userId: user.id, action: "DOCK_CALL_CANCELLED", entityType: "DockCall", entityId: call.id, after: { reason: input.reason, dock: call.dock.code } }, tx);
  }, TX_OPTIONS);
  return { message: `Llamada cancelada: el ${unitLabel(call.pensionStay)} sigue en espera.` };
}

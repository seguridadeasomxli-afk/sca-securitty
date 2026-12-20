import "server-only";
import { systemOptions } from "@/lib/custom-catalogs/service";
import { SEAL_TYPE as SEAL_TYPE_LABELS, TRAILER_TYPE as TRAILER_TYPE_LABELS } from "@/lib/labels";
import { assertValueAvailable } from "@/lib/catalogs/values";
import { assertCheckpointActions } from "@/lib/modules/guards";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { decideEntry } from "@/lib/access/rules";
import { AccessError, OPEN_STATUSES, TX_OPTIONS, createAlert, resolveCheckpoint, uniqueViolation, verifySupervisor } from "@/lib/access/service";
import { screenCargo } from "@/lib/cargo/service";
import { storeEvidence } from "@/lib/storage";
import { formatSiteDate } from "@/lib/time";
import type { PensionArrivalInput, PensionLeaveInput } from "./schemas";

export type PensionArrivalResult =
  | { status: "ok"; pensionStayId: string; message: string; warnings: string[] }
  | { status: "denied"; reasons: string[] }
  | { status: "needs_supervisor"; reasons: string[]; alertId: string };

const DRIVER_ID_TYPE = "idt_LIC_FEDERAL";
/** Estados en los que la unidad sigue físicamente en el patio pensión. */
export const PENSION_OPEN = ["IN_PENSION", "CALLED"] as const;
/** Llamadas a andén vigentes (P3/P4). */
export const ACTIVE_CALL = ["PENDING", "NOTIFIED", "EN_ROUTE"] as const;

function unitLabel(s: { tractorEconomic: string | null; tractorPlate: string | null; trailerEconomic: string | null }): string {
  if (s.tractorEconomic || s.tractorPlate) return `tracto ${s.tractorEconomic ?? ""}${s.tractorPlate ? ` (${s.tractorPlate})` : ""}`.trim();
  return `remolque ${s.trailerEconomic ?? ""}`.trim();
}

async function existingArrival(clientId: string): Promise<PensionArrivalResult | null> {
  const s = await prisma.pensionStay.findUnique({ where: { clientId } });
  if (!s) return null;
  return { status: "ok", pensionStayId: s.id, message: `Llegada ya registrada: ${unitLabel(s)}.`, warnings: [] };
}

// --- Llegada al patio pensión -------------------------------------------------------------

/**
 * Registro completo de llegada al patio pensión (sin inspección de 17 puntos: se hace en la caseta de carga).
 * Lista restringida obligatoria, sellos con foto (CTPAT). El operador no cuenta como persona dentro de la planta:
 * el patio pensión está fuera del perímetro y no entra al pase de lista de evacuación (D-064).
 */
export async function registerPensionArrival(user: CurrentUser, input: PensionArrivalInput): Promise<PensionArrivalResult> {
  const prev = await existingArrival(input.clientId);
  if (prev) return prev;
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, ["pension.entry", ...(input.seals.length ? ["pension.seals"] : [])]);
  const now = new Date();
  const withDriver = input.kind === "UNIT_WITH_DRIVER";

  // Catálogos (C5/C6): valores disponibles en la caseta
  const place = { siteId: cp.siteId, checkpointId: cp.id };
  await assertValueAvailable("tipos-movimiento", input.movementTypeId, place);
  await assertValueAvailable("tipos-operacion", input.operationTypeId, place);
  const [sealTypes, trailerTypes] = await Promise.all([systemOptions("tipo_sello", SEAL_TYPE_LABELS), systemOptions("tipo_remolque", TRAILER_TYPE_LABELS)]);
  if (input.seals.some((sl) => !sealTypes.some((t) => t.value === sl.type))) throw new AccessError("Hay un tipo de sello que ya no se usa en este sitio.");
  if (input.hasTrailer && input.trailer && !trailerTypes.some((t) => t.value === input.trailer!.type)) throw new AccessError("El tipo de remolque elegido ya no se usa.");
  const [movement, operation] = await Promise.all([
    prisma.movementType.findFirst({ where: { id: input.movementTypeId } }),
    prisma.operationType.findFirst({ where: { id: input.operationTypeId, active: true } }),
  ]);
  if (!movement) throw new AccessError("Tipo de movimiento inválido.");
  if (!operation) throw new AccessError("Tipo de operación inválido.");

  const carrier = input.carrierCompanyId ? await prisma.company.findFirst({ where: { id: input.carrierCompanyId, deletedAt: null } }) : null;
  if (input.carrierCompanyId && !carrier) throw new AccessError("La empresa transportista no existe.");
  const carrierSnapshot = carrier ? (carrier.tradeName ?? carrier.legalName) : input.carrierName!.trim();

  const tractorPlate = withDriver ? (input.tractorPlate ?? null) : null;
  const tractorEconomic = withDriver ? (input.tractorEconomic ?? null) : null;
  const trailer = input.hasTrailer ? (input.trailer ?? null) : null;

  // Unidad ya en pensión o dentro de la planta
  if (tractorPlate) {
    const open = await prisma.pensionStay.findFirst({ where: { siteId: cp.siteId, tractorPlate, status: { in: [...PENSION_OPEN] } } });
    if (open) throw new AccessError(`El tracto ${tractorPlate} ya está registrado en el patio pensión.`);
    const inside = await prisma.cargoAccess.findFirst({ where: { tractorPlate, status: { in: [...OPEN_STATUSES] }, deletedAt: null }, include: { site: true } });
    if (inside) throw new AccessError(`El tracto ${tractorPlate} tiene una entrada abierta en ${inside.site.name}; registra primero su salida.`);
  }
  if (trailer) {
    const open = await prisma.pensionStay.findFirst({
      where: { siteId: cp.siteId, status: { in: [...PENSION_OPEN] }, trailerEconomic: { equals: trailer.economic, mode: "insensitive" }, carrierSnapshot },
    });
    if (open) throw new AccessError(`El remolque ${trailer.economic} ya está registrado en el patio pensión.`);
  }

  // Operador: se liga a su ficha (para ARCO y para la lista restringida por persona)
  const profile = withDriver && input.driver ? await prisma.driverProfile.findFirst({ where: { licenseNumber: input.driver.licenseNumber }, include: { person: true } }) : null;
  const driverPerson = input.driver?.personId ? await prisma.person.findFirst({ where: { id: input.driver.personId, deletedAt: null } }) : (profile?.person ?? null);
  const licenseExpiresAt = input.driver ? new Date(`${input.driver.licenseExpiresAt}T12:00:00Z`) : null;

  // Lista restringida (obligatoria): operador, transportista, tracto y remolque
  const screening = await screenCargo({
    siteId: cp.siteId,
    driverPersonId: driverPerson?.id,
    driverName: input.driver?.fullName ?? "",
    licenseNumber: input.driver?.licenseNumber ?? "",
    licenseExpiresAt,
    carrierId: carrier?.id,
    tractorPlate: tractorPlate ?? "",
    trailerPlate: trailer?.plate || null,
  });
  // Sin operador ni tracto, las coincidencias por nombre o placa vacía no aplican
  const restricted = screening.restricted.filter((r) => withDriver || !/^(Chofer|Tracto) /.test(r.subject));
  let supervisorId: string | null = null;
  if (input.supervisor) supervisorId = await verifySupervisor(input.supervisor, cp.siteId, user.id);
  const decision = decideEntry(
    { restricted: restricted.map((r) => ({ ...r.match, reason: `${r.subject} — ${r.match.reason}` })), expired: screening.expired, companySuspended: screening.carrierSuspended },
    !!supervisorId,
  );
  const label = unitLabel({ tractorEconomic, tractorPlate, trailerEconomic: trailer?.economic ?? null });
  const restrictedHit = restricted.length > 0;

  if (decision.kind === "needs_supervisor") {
    const alert = await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: restrictedHit ? "RESTRICTED_MATCH" : "EXPIRED_DOCUMENT",
        severity: restrictedHit ? "CRITICAL" : "HIGH",
        title: `${restrictedHit ? "Lista restringida" : "Documentos vencidos"} en patio pensión: ${label}${input.driver ? ` · ${input.driver.fullName}` : ""}`,
        details: { reasons: decision.reasons, tractorPlate, trailer: trailer?.economic ?? null, carrier: carrierSnapshot, area: "PENSION" },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type, reasons: decision.reasons } }, tx);
      return a;
    });
    return { status: "needs_supervisor", reasons: decision.reasons, alertId: alert.id };
  }
  if (decision.kind === "deny") {
    await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "RESTRICTED_MATCH",
        severity: "CRITICAL",
        title: `Ingreso a patio pensión negado por lista restringida: ${label}`,
        details: { reasons: decision.reasons, tractorPlate, trailer: trailer?.economic ?? null, carrier: carrierSnapshot, area: "PENSION" },
      });
      await writeAudit({ userId: user.id, action: "ACCESS_DENIED", entityType: "Alert", entityId: a.id, after: { reasons: decision.reasons, area: "PENSION", unit: label } }, tx);
    });
    return { status: "denied", reasons: decision.reasons };
  }

  try {
    const stay = await prisma.$transaction(async (tx) => {
      let personId: string | null = driverPerson?.id ?? null;
      if (withDriver && input.driver) {
        if (personId) {
          await tx.person.update({ where: { id: personId }, data: { fullName: input.driver.fullName, companyId: carrier?.id ?? undefined } });
        } else {
          const p = await tx.person.create({
            data: { type: "DRIVER", fullName: input.driver.fullName, companyId: carrier?.id ?? null, idTypeId: DRIVER_ID_TYPE, idNumber: input.driver.licenseNumber },
          });
          personId = p.id;
        }
        await tx.driverProfile.upsert({
          where: { personId },
          create: { personId, licenseNumber: input.driver.licenseNumber, licenseType: input.driver.licenseType, licenseExpiresAt: licenseExpiresAt! },
          update: { licenseNumber: input.driver.licenseNumber, licenseType: input.driver.licenseType, licenseExpiresAt: licenseExpiresAt! },
        });
      }
      const s = await tx.pensionStay.create({
        data: {
          clientId: input.clientId,
          siteId: cp.siteId,
          kind: input.kind,
          driverPersonId: personId,
          driverName: input.driver?.fullName ?? null,
          licenseNumber: input.driver?.licenseNumber ?? null,
          licenseExpiresAt,
          carrierCompanyId: carrier?.id ?? null,
          carrierSnapshot,
          tractorPlate,
          tractorEconomic,
          trailerEconomic: trailer?.economic ?? null,
          trailerPlate: trailer?.plate || null,
          trailerType: trailer?.type ?? null,
          containerNumber: trailer?.containerNumber || null,
          movementTypeId: movement.id,
          operationTypeId: operation.id,
          shipmentCode: input.shipmentCode || null,
          customerRef: input.customerRef?.trim() || null,
          loaded: input.loaded,
          location: input.location?.trim() || null,
          notes: input.notes?.trim() || null,
          status: "IN_PENSION",
          arrivedAt: now,
          arrivalCheckpointId: cp.id,
          arrivalUserId: user.id,
        },
      });
      for (const seal of input.seals) {
        const ps = await tx.pensionSeal.create({
          data: { siteId: cp.siteId, pensionStayId: s.id, number: seal.number, type: seal.type, position: seal.position?.trim() || null, recordedById: user.id },
        });
        await storeEvidence(tx, { kind: "SEAL_PHOTO", entityType: "PensionSeal", entityId: ps.id, dataUrl: seal.photo, uploadedById: user.id, siteCode: cp.site.code });
      }
      if (input.driver) {
        await storeEvidence(tx, { kind: "PERSON_PHOTO", entityType: "PensionStay", entityId: s.id, dataUrl: input.driver.photo, uploadedById: user.id, siteCode: cp.site.code });
      }
      if (supervisorId) {
        const type = restrictedHit ? "RESTRICTED_OVERRIDE" : "EXPIRED_DOCUMENT_OVERRIDE";
        const auth = await tx.exceptionAuthorization.create({
          data: { siteId: cp.siteId, type, entityType: "PensionStay", entityId: s.id, justification: input.supervisor!.justification.trim(), requestedById: user.id, grantedById: supervisorId },
        });
        if (input.alertId) {
          await tx.alert.updateMany({
            where: { id: input.alertId, siteId: cp.siteId, status: "OPEN" },
            data: { status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: supervisorId },
          });
        }
        await writeAudit({ userId: supervisorId, action: "EXCEPTION_AUTHORIZED", entityType: "ExceptionAuthorization", entityId: auth.id, after: { type, pensionStayId: s.id, requestedBy: user.id } }, tx);
      }
      await writeAudit(
        {
          userId: user.id,
          action: "PENSION_ARRIVAL",
          entityType: "PensionStay",
          entityId: s.id,
          after: {
            kind: input.kind,
            unit: label,
            trailer: trailer?.economic ?? null,
            movement: movement.code,
            operation: operation.code,
            shipment: input.shipmentCode ?? null,
            loaded: input.loaded,
            seals: input.seals.map((x) => x.number),
            checkpoint: cp.code,
            supervisorId,
          },
        },
        tx,
      );
      return s;
    }, TX_OPTIONS);

    const warnings: string[] = [];
    if (licenseExpiresAt && licenseExpiresAt.getTime() - now.getTime() < 30 * 86_400_000) warnings.push(`La licencia federal vence el ${formatSiteDate(licenseExpiresAt, cp.site.timezone)}.`);
    return { status: "ok", pensionStayId: stay.id, message: `Llegada a patio pensión registrada: ${label}${trailer && tractorPlate ? ` con remolque ${trailer.economic}` : ""}`, warnings };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("clientId")) return (await existingArrival(input.clientId))!;
    if (u?.includes("open_tractor") || u?.includes("tractor")) throw new AccessError(`El tracto ${tractorPlate} acaba de registrarse en el patio pensión.`);
    if (u?.includes("licenseNumber")) throw new AccessError("Esa licencia federal está registrada a nombre de otra persona.");
    throw e;
  }
}

// --- Salida del patio pensión sin llamada ------------------------------------------------------

/** La unidad se retira del patio pensión sin entrar a la planta. Cancela la llamada vigente, si la hay. */
export async function registerPensionLeave(user: CurrentUser, input: PensionLeaveInput): Promise<{ message: string }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "pension.exit");
  const stay = await prisma.pensionStay.findFirst({ where: { id: input.pensionStayId, siteId: cp.siteId } });
  if (!stay) throw new AccessError("La unidad no está en el patio pensión de este sitio.");
  if (!(PENSION_OPEN as readonly string[]).includes(stay.status)) throw new AccessError("La unidad ya salió del patio pensión.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Bloqueo optimista: solo si sigue abierta (otra caseta pudo darle salida)
    const upd = await tx.pensionStay.updateMany({
      where: { id: stay.id, status: { in: [...PENSION_OPEN] } },
      data: { status: "LEFT", departedAt: now, departureCheckpointId: cp.id, departureUserId: user.id, departureNotes: input.reason },
    });
    if (upd.count !== 1) throw new AccessError("La unidad ya salió del patio pensión.");
    const calls = await tx.dockCall.findMany({ where: { pensionStayId: stay.id, status: { in: [...ACTIVE_CALL] } }, select: { id: true } });
    for (const c of calls) {
      await tx.dockCall.update({ where: { id: c.id }, data: { status: "CANCELLED", cancelledAt: now, cancelledById: user.id, cancelReason: "La unidad se retiró del patio pensión." } });
      await writeAudit({ userId: user.id, action: "DOCK_CALL_CANCELLED", entityType: "DockCall", entityId: c.id, after: { reason: "pension_leave" } }, tx);
    }
    await writeAudit({ userId: user.id, action: "PENSION_LEAVE", entityType: "PensionStay", entityId: stay.id, after: { reason: input.reason, checkpoint: cp.code, cancelledCalls: calls.length } }, tx);
  }, TX_OPTIONS);
  return { message: `Salida del patio pensión registrada: ${unitLabel(stay)}.` };
}

// --- Atención de llamadas a andén en la caseta del patio pensión ---------------------------------

async function siteCall(siteId: string, dockCallId: string) {
  const call = await prisma.dockCall.findFirst({ where: { id: dockCallId, siteId }, include: { pensionStay: true, dock: true } });
  if (!call) throw new AccessError("No se encontró la llamada en este sitio.");
  return call;
}

/** «Avisé al operador» (o «Avisé a yarda» si es un remolque solo). */
export async function notifyDockCall(user: CurrentUser, input: { checkpointId: string; dockCallId: string }): Promise<{ message: string }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "pension.calls");
  const call = await siteCall(cp.siteId, input.dockCallId);
  if (call.status !== "PENDING") throw new AccessError(call.status === "CANCELLED" ? "Embarques canceló esta llamada." : "La llamada ya fue avisada.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const upd = await tx.dockCall.updateMany({ where: { id: call.id, status: "PENDING" }, data: { status: "NOTIFIED", notifiedAt: now, notifiedById: user.id } });
    if (upd.count !== 1) throw new AccessError("La llamada cambió mientras tanto. Actualiza la pantalla.");
    await writeAudit({ userId: user.id, action: "DOCK_CALL_NOTIFIED", entityType: "DockCall", entityId: call.id, after: { checkpoint: cp.code, dock: call.dock.code } }, tx);
  }, TX_OPTIONS);
  return { message: `${call.pensionStay.kind === "TRAILER_ONLY" ? "Yarda avisada" : "Operador avisado"}: ${unitLabel(call.pensionStay)} a ${call.dock.name}.` };
}

/** «Dar salida de pensión»: la unidad va en camino a la caseta de carga. Si no se había avisado, la salida lo implica. */
export async function departPensionToPlant(user: CurrentUser, input: { checkpointId: string; dockCallId: string }): Promise<{ message: string }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "pension.calls");
  const call = await siteCall(cp.siteId, input.dockCallId);
  if (call.status !== "PENDING" && call.status !== "NOTIFIED") throw new AccessError(call.status === "CANCELLED" ? "Embarques canceló esta llamada." : "La unidad ya salió del patio pensión.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const upd = await tx.dockCall.updateMany({
      where: { id: call.id, status: { in: ["PENDING", "NOTIFIED"] } },
      data: { status: "EN_ROUTE", departedAt: now, departedById: user.id, ...(call.status === "PENDING" ? { notifiedAt: now, notifiedById: user.id } : {}) },
    });
    if (upd.count !== 1) throw new AccessError("La llamada cambió mientras tanto. Actualiza la pantalla.");
    const st = await tx.pensionStay.updateMany({
      where: { id: call.pensionStayId, status: "CALLED" },
      data: { status: "DEPARTED_TO_PLANT", departedAt: now, departureCheckpointId: cp.id, departureUserId: user.id },
    });
    if (st.count !== 1) throw new AccessError("La unidad ya no está en el patio pensión.");
    await writeAudit({ userId: user.id, action: "PENSION_DEPART", entityType: "PensionStay", entityId: call.pensionStayId, after: { dockCallId: call.id, dock: call.dock.code, checkpoint: cp.code } }, tx);
  }, TX_OPTIONS);
  return { message: `Salida del patio pensión: ${unitLabel(call.pensionStay)} va a ${call.dock.name}. La caseta de carga lo registra de nuevo.` };
}

import "server-only";
import { assertCheckpointActions } from "@/lib/modules/guards";
import { CustomFieldsError, validateCustomFields } from "@/lib/custom-fields/service";
import { resolveEmployeeCode } from "@/lib/access/badges";
import type { Employee, Prisma } from "@prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { decideEntry, isOutsideHours, matchRestricted } from "@/lib/access/rules";
import {
  AccessError,
  OPEN_STATUSES,
  TX_OPTIONS,
  createAlert,
  localHHMM,
  resolveCheckpoint,
  restrictedRows,
  screenPerson,
  uniqueViolation,
  verifySupervisor,
} from "@/lib/access/service";
import { VEHICLE_CATEGORY } from "@/lib/labels";
import { storeEvidence } from "@/lib/storage";
import { formatSiteTime, localToUtc, siteYmd } from "@/lib/time";
import { isTripOverdue, odometerError } from "./rules";
import type { PersonPick, UtilityDepartureInput, UtilityReturnInput, VehicleEntryInput, VehicleExitInput } from "./schemas";

export type VehicleEntryResult =
  | { status: "ok"; vehicleAccessId: string; message: string; warnings: string[] }
  | { status: "denied"; vehicleAccessId: string; reasons: string[] }
  | { status: "needs_supervisor"; reasons: string[]; alertId: string };

type Checkpoint = Awaited<ReturnType<typeof resolveCheckpoint>>;

// --- Búsquedas ----------------------------------------------------------------------

/** Vehículo del catálogo por placas (ya normalizadas). */
export async function findVehicleByPlate(plate: string) {
  return prisma.vehicle.findFirst({
    where: { plate, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    include: { ownerEmployee: true, ownerPerson: true, company: true },
  });
}

/** ¿La placa ya está dentro (vehículo ligero o tracto) en cualquier sitio? */
async function openByPlate(plate: string) {
  const [va, cargo] = await Promise.all([
    prisma.vehicleAccess.findFirst({ where: { plate, status: { in: [...OPEN_STATUSES] }, deletedAt: null }, include: { site: true } }),
    prisma.cargoAccess.findFirst({ where: { tractorPlate: plate, status: { in: [...OPEN_STATUSES] }, deletedAt: null }, include: { site: true } }),
  ]);
  if (va) return { at: va.entryAt, site: va.site };
  if (cargo) return { at: cargo.entryAt, site: cargo.site };
  return null;
}

/** Empleado por gafete (firmado o heredado) o número; gafete inválido → error (SEC-023). */
async function findEmployeeByCode(code: string, siteId: string) {
  const r = await resolveEmployeeCode(code, siteId);
  if (!r) return null;
  if ("error" in r) throw new AccessError(r.error);
  return prisma.employee.findUnique({ where: { id: r.employeeId } });
}

// --- Conductor y ocupantes -------------------------------------------------------------

interface ResolvedOccupant {
  name: string;
  /** Registro de persona abierto que se ligará al vehículo. */
  recordId?: string;
  /** Empleado sin entrada abierta: se registra su entrada junto con el vehículo. */
  employee?: Employee;
}

async function resolveOccupant(pick: PersonPick, cp: Checkpoint): Promise<ResolvedOccupant> {
  if (pick.kind === "record") {
    const r = await prisma.accessRecord.findFirst({
      where: { id: pick.value, deletedAt: null },
      include: { vehicleAccess: true },
    });
    if (!r || r.siteId !== cp.siteId || r.status !== "OPEN") throw new AccessError("Una de las personas seleccionadas ya no está dentro del sitio.");
    if (r.cargoAccessId) throw new AccessError(`${r.fullNameSnapshot} viaja en una unidad de carga.`);
    if (r.vehicleAccess && r.vehicleAccess.status === "OPEN") {
      throw new AccessError(`${r.fullNameSnapshot} ya está registrado en el vehículo ${r.vehicleAccess.plate}.`);
    }
    return { name: r.fullNameSnapshot, recordId: r.id };
  }
  const emp = await findEmployeeByCode(pick.value, cp.siteId);
  if (!emp) throw new AccessError(`No se encontró al empleado «${pick.value}».`);
  if (emp.status !== "ACTIVE") throw new AccessError(`${emp.fullName} está dado de baja; no puede ingresar.`);
  const open = await prisma.accessRecord.findFirst({
    where: { employeeId: emp.id, status: { in: [...OPEN_STATUSES] }, deletedAt: null },
    include: { vehicleAccess: true, site: true },
  });
  if (open) {
    if (open.siteId !== cp.siteId) throw new AccessError(`${emp.fullName} tiene una entrada abierta en ${open.site.name}.`);
    if (open.vehicleAccess && open.vehicleAccess.status === "OPEN") {
      throw new AccessError(`${emp.fullName} ya está registrado en el vehículo ${open.vehicleAccess.plate}.`);
    }
    return { name: emp.fullName, recordId: open.id };
  }
  const s = await screenPerson({ siteId: cp.siteId, personType: "EMPLOYEE", fullName: emp.fullName });
  const d = decideEntry({ ...s, expired: [] }, false);
  if (d.kind !== "allow") {
    throw new AccessError(`${emp.fullName}: ${d.reasons.join("; ")}. Registra primero su entrada como persona con autorización.`);
  }
  return { name: emp.fullName, employee: emp };
}

// --- Entrada de vehículo ligero ----------------------------------------------------------

async function existingVehicleEntry(clientId: string): Promise<VehicleEntryResult | null> {
  const v = await prisma.vehicleAccess.findUnique({ where: { clientId } });
  if (!v) return null;
  if (v.status === "DENIED") return { status: "denied", vehicleAccessId: v.id, reasons: ["Acceso negado (registro previo)."] };
  return { status: "ok", vehicleAccessId: v.id, message: `Entrada ya registrada: ${v.plate}.`, warnings: [] };
}

export async function registerVehicleEntry(user: CurrentUser, input: VehicleEntryInput): Promise<VehicleEntryResult> {
  const prev = await existingVehicleEntry(input.clientId);
  if (prev) return prev;
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, `light_vehicle.entry.${input.category.toLowerCase()}`);
  if (!input.driver) throw new AccessError("Indica quién conduce.");
  const custom = await validateCustomFields("VEHICLE_ACCESS", { siteId: cp.siteId, checkpointId: cp.id }, input.customFields, { appliesTo: input.category }).catch((e) => {
    throw e instanceof CustomFieldsError ? new AccessError(e.message) : e;
  });

  const open = await openByPlate(input.plate);
  if (open) {
    await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "DUPLICATE_ENTRY",
        severity: "HIGH",
        title: `Entrada duplicada de vehículo: ${input.plate}`,
        details: { plate: input.plate },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type } }, tx);
    });
    throw new AccessError(`Las placas ${input.plate} ya tienen una entrada abierta desde ${formatSiteTime(open.at, open.site.timezone)} en ${open.site.name}. Registra primero su salida.`);
  }

  const vehicle = await findVehicleByPlate(input.plate);
  const people = [input.driver, ...input.occupants];
  const resolved: ResolvedOccupant[] = [];
  for (const p of people) resolved.push(await resolveOccupant(p, cp));
  const driver = resolved[0]!;

  const restricted = matchRestricted(await restrictedRows(cp.siteId), { siteId: cp.siteId, vehicleId: vehicle?.id, plate: input.plate });
  let supervisorId: string | null = null;
  if (input.supervisor) supervisorId = await verifySupervisor(input.supervisor, cp.siteId, user.id);
  const decision = decideEntry({ restricted, expired: [], companySuspended: false }, !!supervisorId);

  if (decision.kind === "needs_supervisor") {
    const alert = await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "RESTRICTED_MATCH",
        severity: "CRITICAL",
        title: `Vehículo en lista restringida: ${input.plate}`,
        details: { plate: input.plate, driver: driver.name, reasons: decision.reasons },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type, reasons: decision.reasons } }, tx);
      return a;
    });
    return { status: "needs_supervisor", reasons: decision.reasons, alertId: alert.id };
  }

  const now = new Date();
  const denied = decision.kind === "deny";
  try {
    const result = await prisma.$transaction(async (tx) => {
      const va = await tx.vehicleAccess.create({
        data: {
          customFields: custom.values as Prisma.InputJsonObject,
          customFieldsVersion: custom.version,
          clientId: input.clientId,
          siteId: cp.siteId,
          vehicleId: vehicle?.id,
          category: input.category,
          plate: input.plate,
          plateState: input.plateState?.trim() || vehicle?.plateState || null,
          make: input.make.trim(),
          model: input.model?.trim() || null,
          color: input.color.trim(),
          vehicleType: input.vehicleType?.trim() || null,
          driverName: driver.name,
          occupantCount: resolved.length,
          occupantNames: resolved.map((r) => r.name),
          checklist: input.checklist as Prisma.InputJsonValue,
          parkingSpot: input.parkingSpot?.trim() || null,
          status: denied ? "DENIED" : "OPEN",
          entryAt: now,
          exitAt: denied ? now : null,
          entryCheckpointId: cp.id,
          entryUserId: user.id,
          notes: input.notes?.trim() || null,
        },
      });
      for (const photo of input.photos) {
        await storeEvidence(tx, { kind: "VEHICLE_PHOTO", entityType: "VehicleAccess", entityId: va.id, dataUrl: photo, uploadedById: user.id, siteCode: cp.site.code });
      }

      if (denied) {
        const a = await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "RESTRICTED_MATCH",
          severity: "CRITICAL",
          title: `Acceso negado a vehículo en lista restringida: ${input.plate}`,
          details: { reasons: decision.reasons, driver: driver.name },
          vehicleAccessId: va.id,
        });
        await writeAudit({ userId: user.id, action: "ACCESS_DENIED", entityType: "VehicleAccess", entityId: va.id, after: { plate: input.plate, reasons: decision.reasons, alertId: a.id } }, tx);
        return { va, denied: true };
      }

      // Personas: se ligan las que ya estaban dentro y se registra la entrada de empleados
      for (const occ of resolved) {
        if (occ.recordId) {
          await tx.accessRecord.update({ where: { id: occ.recordId }, data: { vehicleAccessId: va.id } });
        } else if (occ.employee) {
          const r = await tx.accessRecord.create({
            data: {
              clientId: crypto.randomUUID(),
              siteId: cp.siteId,
              personType: "EMPLOYEE",
              employeeId: occ.employee.id,
              fullNameSnapshot: occ.employee.fullName,
              companySnapshot: occ.employee.department ?? null,
              accessLevelId: occ.employee.accessLevelId,
              vehicleAccessId: va.id,
              status: "OPEN",
              entryAt: now,
              entryCheckpointId: cp.id,
              entryUserId: user.id,
            },
          });
          await writeAudit(
            { userId: user.id, action: "ACCESS_ENTRY", entityType: "AccessRecord", entityId: r.id, after: { personType: "EMPLOYEE", employeeNumber: occ.employee.employeeNumber, checkpoint: cp.code, vehicle: input.plate } },
            tx,
          );
        }
      }

      if (supervisorId) {
        const auth = await tx.exceptionAuthorization.create({
          data: {
            siteId: cp.siteId,
            type: "RESTRICTED_OVERRIDE",
            entityType: "VehicleAccess",
            entityId: va.id,
            justification: input.supervisor!.justification.trim(),
            requestedById: user.id,
            grantedById: supervisorId,
          },
        });
        if (input.alertId) {
          await tx.alert.updateMany({
            where: { id: input.alertId, siteId: cp.siteId, status: "OPEN" },
            data: { vehicleAccessId: va.id, status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: supervisorId },
          });
        }
        await writeAudit(
          { userId: supervisorId, action: "EXCEPTION_AUTHORIZED", entityType: "ExceptionAuthorization", entityId: auth.id, after: { type: "RESTRICTED_OVERRIDE", vehicleAccessId: va.id, requestedBy: user.id } },
          tx,
        );
      }

      // Vehículo nuevo: se agrega al catálogo para autocompletar la próxima vez
      if (!vehicle) {
        const ownerEmployee = resolved[0]?.employee?.id ?? null;
        await tx.vehicle.create({
          data: {
            category: input.category,
            plate: input.plate,
            plateState: input.plateState?.trim() || null,
            make: input.make.trim(),
            model: input.model?.trim() || null,
            color: input.color.trim(),
            vehicleType: input.vehicleType?.trim() || null,
            ownerEmployeeId: input.category === "EMPLOYEE" ? ownerEmployee : null,
          },
        });
      }

      await writeAudit(
        {
          userId: user.id,
          action: "ACCESS_ENTRY",
          entityType: "VehicleAccess",
          entityId: va.id,
          after: { plate: input.plate, category: input.category, driver: driver.name, occupants: resolved.length, checkpoint: cp.code, supervisorId },
        },
        tx,
      );
      return { va, denied: false };
    }, TX_OPTIONS);

    if (result.denied) return { status: "denied", vehicleAccessId: result.va.id, reasons: decision.kind === "deny" ? decision.reasons : [] };
    const warnings: string[] = [];
    const issues = Object.entries(input.checklist).filter(([, ok]) => ok === false).length;
    if (issues) warnings.push(`Revisión visual con ${issues} observación(es); quedó registrada.`);
    return {
      status: "ok",
      vehicleAccessId: result.va.id,
      message: `Entrada registrada: ${input.plate} · ${VEHICLE_CATEGORY[input.category]} · conduce ${driver.name}`,
      warnings,
    };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("clientId")) return (await existingVehicleEntry(input.clientId))!;
    if (u?.includes("plate")) throw new AccessError(`Las placas ${input.plate} acaban de registrarse en otra caseta.`);
    if (u?.includes("employee")) throw new AccessError("Uno de los empleados acaba de registrar su entrada en otra caseta. Intenta de nuevo.");
    throw e;
  }
}

// --- Salida de vehículo ligero ------------------------------------------------------------

export async function registerVehicleExit(user: CurrentUser, input: VehicleExitInput): Promise<{ message: string; warnings: string[] }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  const va = await prisma.vehicleAccess.findFirst({
    where: { id: input.vehicleAccessId, deletedAt: null },
    include: { occupants: { where: { status: "OPEN", deletedAt: null }, include: { items: true } } },
  });
  if (!va || va.siteId !== cp.siteId) throw new AccessError("No se encontró el vehículo en este sitio.");
  if (va.status === "CLOSED") return { message: `La salida de ${va.plate} ya estaba registrada.`, warnings: [] };
  if (va.status !== "OPEN") throw new AccessError("Este registro no admite salida.");
  await assertCheckpointActions(user, cp, "light_vehicle.exit", { openedAt: va.entryAt });

  const toClose = va.occupants.filter((o) => input.closeRecordIds.includes(o.id));
  for (const o of toClose) {
    if (o.badgeId || o.items.length) throw new AccessError(`${o.fullNameSnapshot} debe registrar su salida como persona (gafete o pertenencias).`);
  }
  const now = new Date();
  const warnings: string[] = [];
  await prisma.$transaction(async (tx) => {
    const upd = await tx.vehicleAccess.updateMany({
      where: { id: va.id, status: "OPEN" },
      data: {
        status: "CLOSED",
        exitAt: now,
        exitCheckpointId: cp.id,
        exitUserId: user.id,
        notes: input.exitNotes?.trim() ? [va.notes, `Salida: ${input.exitNotes.trim()}`].filter(Boolean).join("\n") : va.notes,
      },
    });
    if (upd.count === 0) return;
    for (const o of toClose) {
      const r = await tx.accessRecord.updateMany({
        where: { id: o.id, status: "OPEN" },
        data: { status: "CLOSED", exitAt: now, exitCheckpointId: cp.id, exitUserId: user.id },
      });
      if (r.count) {
        await writeAudit({ userId: user.id, action: "ACCESS_EXIT", entityType: "AccessRecord", entityId: o.id, before: { status: "OPEN" }, after: { status: "CLOSED", checkpoint: cp.code, vehicle: va.plate } }, tx);
      }
    }
    const issues = Object.entries(input.checklist).filter(([, ok]) => ok === false).map(([k]) => k);
    await writeAudit(
      {
        userId: user.id,
        action: "ACCESS_EXIT",
        entityType: "VehicleAccess",
        entityId: va.id,
        before: { status: "OPEN" },
        after: { status: "CLOSED", checkpoint: cp.code, closedOccupants: toClose.map((o) => o.fullNameSnapshot), checklistIssues: issues },
      },
      tx,
    );
  }, TX_OPTIONS);

  const stillInside = va.occupants.filter((o) => !input.closeRecordIds.includes(o.id));
  if (stillInside.length) warnings.push(`Siguen dentro (registra su salida como persona): ${stillInside.map((o) => o.fullNameSnapshot).join(", ")}.`);
  return { message: `Salida registrada: ${va.plate}`, warnings };
}

// --- Utilitarios ----------------------------------------------------------------------------

/** Hora "HH:MM" en la zona del sitio → instante; si ya pasó hoy, se entiende mañana. */
export function expectedReturnAt(hhmm: string, tz: string, now = new Date()): Date {
  let at = localToUtc(siteYmd(now, tz), hhmm, tz);
  if (at.getTime() <= now.getTime()) at = new Date(at.getTime() + 24 * 3600_000);
  return at;
}

export async function registerUtilityDeparture(user: CurrentUser, input: UtilityDepartureInput): Promise<{ tripId: string; message: string; warnings: string[] }> {
  const prev = await prisma.utilityTrip.findUnique({ where: { clientId: input.clientId }, include: { vehicle: true } });
  if (prev) return { tripId: prev.id, message: `Salida ya registrada: ${prev.vehicle.economicNumber ?? prev.vehicle.plate}.`, warnings: [] };
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "utility.departure");
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: input.vehicleId, deletedAt: null, active: true, category: { in: ["COMPANY_UTILITY", "COMPANY_PICKUP"] } },
  });
  if (!vehicle) throw new AccessError("El utilitario no existe o no está activo.");
  const responsible = await findEmployeeByCode(input.responsibleCode, cp.siteId);
  if (!responsible || responsible.status !== "ACTIVE") throw new AccessError("No se encontró un empleado activo con ese gafete o número.");
  const custom = await validateCustomFields("UTILITY_TRIP", { siteId: cp.siteId, checkpointId: cp.id }, input.customFields).catch((e) => {
    throw e instanceof CustomFieldsError ? new AccessError(e.message) : e;
  });

  const openTrip = await prisma.utilityTrip.findFirst({ where: { vehicleId: vehicle.id, status: "OPEN", deletedAt: null } });
  if (openTrip) throw new AccessError(`El utilitario ${vehicle.economicNumber ?? vehicle.plate} ya está fuera; registra primero su regreso.`);
  const last = await prisma.utilityTrip.findFirst({ where: { vehicleId: vehicle.id, odometerIn: { not: null }, deletedAt: null }, orderBy: { returnedAt: "desc" } });
  if (last?.odometerIn && input.odometerOut < last.odometerIn) {
    throw new AccessError(`El kilometraje (${input.odometerOut}) es menor al del último regreso (${last.odometerIn}).`);
  }

  const now = new Date();
  const expected = expectedReturnAt(input.expectedReturn, cp.site.timezone, now);
  const warnings: string[] = [];
  try {
    const trip = await prisma.$transaction(async (tx) => {
      const t = await tx.utilityTrip.create({
        data: {
          customFields: custom.values as Prisma.InputJsonObject,
          customFieldsVersion: custom.version,
          clientId: input.clientId,
          siteId: cp.siteId,
          vehicleId: vehicle.id,
          responsibleEmployeeId: responsible.id,
          destination: input.destination.trim(),
          authorizedBy: input.authorizedBy.trim(),
          expectedReturnAt: expected,
          departedAt: now,
          odometerOut: input.odometerOut,
          fuelOut: input.fuelOut,
          checklistOut: input.checklist as Prisma.InputJsonValue,
          departureCheckpointId: cp.id,
          departureUserId: user.id,
          notes: input.notes?.trim() || null,
        },
      });
      for (const photo of input.photos) {
        await storeEvidence(tx, { kind: "VEHICLE_PHOTO", entityType: "UtilityTrip", entityId: t.id, dataUrl: photo, uploadedById: user.id, siteCode: cp.site.code });
      }
      const hours = cp.site.operatingHours as { start: string; end: string } | null;
      if (isOutsideHours(localHHMM(now, cp.site.timezone), hours)) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "UTILITY_OVERDUE",
          severity: "MEDIUM",
          title: `Utilitario sale fuera de horario: ${vehicle.economicNumber ?? vehicle.plate}`,
          details: { tripId: t.id, hours, reason: "off_hours" },
        });
        warnings.push("Salida fuera del horario permitido: se generó alerta.");
      }
      await writeAudit(
        {
          userId: user.id,
          action: "UTILITY_DEPARTURE",
          entityType: "UtilityTrip",
          entityId: t.id,
          after: { vehicle: vehicle.economicNumber ?? vehicle.plate, responsible: responsible.employeeNumber, destination: t.destination, odometerOut: t.odometerOut, fuelOut: t.fuelOut },
        },
        tx,
      );
      return t;
    }, TX_OPTIONS);
    return {
      tripId: trip.id,
      message: `Salida registrada: ${vehicle.economicNumber ?? vehicle.plate} · ${responsible.fullName} · regreso estimado ${formatSiteTime(expected, cp.site.timezone)}`,
      warnings,
    };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("vehicle")) throw new AccessError("El utilitario acaba de registrarse como fuera en otra caseta.");
    if (u?.includes("clientId")) {
      const t = (await prisma.utilityTrip.findUnique({ where: { clientId: input.clientId } }))!;
      return { tripId: t.id, message: "Salida ya registrada.", warnings: [] };
    }
    throw e;
  }
}

export async function registerUtilityReturn(user: CurrentUser, input: UtilityReturnInput): Promise<{ message: string; warnings: string[] }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  const trip = await prisma.utilityTrip.findFirst({ where: { id: input.tripId, deletedAt: null }, include: { vehicle: true } });
  if (!trip || trip.siteId !== cp.siteId) throw new AccessError("No se encontró la salida del utilitario en este sitio.");
  const name = trip.vehicle.economicNumber ?? trip.vehicle.plate;
  if (trip.status === "CLOSED") return { message: `El regreso de ${name} ya estaba registrado.`, warnings: [] };
  await assertCheckpointActions(user, cp, "utility.return", { openedAt: trip.departedAt });
  const err = odometerError(trip.odometerOut, input.odometerIn);
  if (err) throw new AccessError(err);

  const now = new Date();
  const late = isTripOverdue(trip.expectedReturnAt, now);
  const warnings: string[] = [];
  await prisma.$transaction(async (tx: Tx) => {
    const upd = await tx.utilityTrip.updateMany({
      where: { id: trip.id, status: "OPEN" },
      data: {
        status: "CLOSED",
        returnedAt: now,
        odometerIn: input.odometerIn,
        fuelIn: input.fuelIn,
        checklistIn: input.checklist as Prisma.InputJsonValue,
        returnCheckpointId: cp.id,
        returnUserId: user.id,
        notes: input.notes?.trim() ? [trip.notes, `Regreso: ${input.notes.trim()}`].filter(Boolean).join("\n") : trip.notes,
      },
    });
    if (upd.count === 0) return;
    for (const photo of input.photos) {
      await storeEvidence(tx, { kind: "VEHICLE_PHOTO", entityType: "UtilityTrip", entityId: trip.id, dataUrl: photo, uploadedById: user.id, siteCode: cp.site.code });
    }
    if (late) {
      const existing = await tx.alert.findFirst({
        where: { type: "UTILITY_OVERDUE", siteId: cp.siteId, details: { path: ["tripId"], equals: trip.id }, NOT: { details: { path: ["reason"], equals: "off_hours" } } },
      });
      if (!existing) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "UTILITY_OVERDUE",
          severity: "MEDIUM",
          title: `Utilitario regresó después del tiempo estimado: ${name}`,
          details: { tripId: trip.id, expectedReturnAt: trip.expectedReturnAt?.toISOString(), returnedAt: now.toISOString() },
        });
      }
      warnings.push("Regresó después de la hora estimada: se generó alerta.");
    }
    const issues = Object.entries(input.checklist).filter(([, ok]) => ok === false).length;
    if (issues) warnings.push(`Revisión visual con ${issues} observación(es); quedó registrada.`);
    await writeAudit(
      {
        userId: user.id,
        action: "UTILITY_RETURN",
        entityType: "UtilityTrip",
        entityId: trip.id,
        before: { status: "OPEN" },
        after: { status: "CLOSED", odometerIn: input.odometerIn, fuelIn: input.fuelIn, km: input.odometerIn - trip.odometerOut, late },
      },
      tx,
    );
  }, TX_OPTIONS);
  return { message: `Regreso registrado: ${name} · ${input.odometerIn - trip.odometerOut} km`, warnings };
}

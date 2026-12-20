import "server-only";
import { CustomFieldsError, validateCustomFields } from "@/lib/custom-fields/service";
import { systemOptions } from "@/lib/custom-catalogs/service";
import { SEAL_TYPE as SEAL_TYPE_LABELS, TRAILER_TYPE as TRAILER_TYPE_LABELS } from "@/lib/labels";
import { assertValueAvailable, availableValues, movementBehavior } from "@/lib/catalogs/values";
import { assertCheckpointActions, assertSiteActions } from "@/lib/modules/guards";
import type { Prisma } from "@prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { decideEntry, matchRestricted, type ExpiredItem, type RestrictedMatch } from "@/lib/access/rules";
import {
  AccessError,
  OPEN_STATUSES,
  TX_OPTIONS,
  createAlert,
  expiredFromDocs,
  resolveCheckpoint,
  restrictedRows,
  uniqueViolation,
  verifySupervisor,
} from "@/lib/access/service";
import { storeEvidence } from "@/lib/storage";
import { encryptCompanions } from "@/lib/security/field-crypto";
import { formatSiteDate, formatSiteTime } from "@/lib/time";
import { compareSeals, expectedExitSeals, inspectionOutcome, movementRules, normalizePlate } from "@/lib/vehicles/rules";
import type { CargoEntryInput, CargoExitInput, DockActionInput, InspectionInput, SealInput } from "./schemas";

export type CargoEntryResult =
  | { status: "ok"; cargoAccessId: string; message: string; warnings: string[] }
  | { status: "blocked"; cargoAccessId: string; message: string; reasons: string[] }
  | { status: "denied"; cargoAccessId: string; reasons: string[] }
  | { status: "needs_supervisor"; reasons: string[]; alertId: string };

export type CargoExitResult =
  | { status: "ok"; message: string; warnings: string[] }
  | { status: "blocked"; reasons: string[]; alertId: string };

const DRIVER_ID_TYPE = "idt_LIC_FEDERAL";
const CARRIER_LEVEL = "al_carrier";

// --- Utilidades -----------------------------------------------------------------------

async function existingCargoEntry(clientId: string): Promise<CargoEntryResult | null> {
  const c = await prisma.cargoAccess.findUnique({ where: { clientId } });
  if (!c) return null;
  if (c.status === "DENIED") return { status: "denied", cargoAccessId: c.id, reasons: ["Acceso negado (registro previo)."] };
  if (c.status === "EXIT_BLOCKED") return { status: "blocked", cargoAccessId: c.id, message: `Entrada ya registrada: ${c.tractorEconomic ?? c.tractorPlate}.`, reasons: [c.blockedReason ?? "Salida bloqueada"] };
  return { status: "ok", cargoAccessId: c.id, message: `Entrada ya registrada: ${c.tractorEconomic ?? c.tractorPlate}.`, warnings: [] };
}

async function saveSeals(tx: Tx, args: { cargoAccessId: string; phase: "ENTRY" | "LOADING" | "EXIT"; seals: SealInput[]; matches: (n: string) => boolean | null; userId: string; siteCode: string }) {
  for (const s of args.seals) {
    const seal = await tx.seal.create({
      data: {
        cargoAccessId: args.cargoAccessId,
        phase: args.phase,
        number: s.number,
        type: s.type,
        position: s.position?.trim() || null,
        matches: args.matches(s.number),
        recordedById: args.userId,
      },
    });
    await storeEvidence(tx, { kind: "SEAL_PHOTO", entityType: "Seal", entityId: seal.id, dataUrl: s.photo, uploadedById: args.userId, siteCode: args.siteCode });
  }
}

async function saveInspection(tx: Tx, args: { cargoAccessId: string; phase: "ENTRY" | "EXIT"; inspection: InspectionInput; result: "APPROVED" | "REJECTED"; userId: string; siteCode: string }) {
  const ins = await tx.inspection.create({
    data: {
      cargoAccessId: args.cargoAccessId,
      phase: args.phase,
      result: args.result,
      performedById: args.userId,
      performedAt: new Date(),
      notes: args.inspection.notes?.trim() || null,
    },
  });
  for (const it of [...args.inspection.items].sort((a, b) => a.point - b.point)) {
    const item = await tx.inspectionItem.create({
      data: { inspectionId: ins.id, point: it.point, ok: it.ok, notes: it.notes?.trim() || null },
    });
    if (it.photo) {
      await storeEvidence(tx, { kind: "INSPECTION_PHOTO", entityType: "InspectionItem", entityId: item.id, dataUrl: it.photo, uploadedById: args.userId, siteCode: args.siteCode });
    }
  }
  return ins;
}

/** Busca el remolque en el catálogo por económico (y transportista) o por placas. */
async function findTrailer(economic: string, plate: string | null | undefined, carrierId: string | null) {
  const byEconomic = await prisma.trailer.findMany({
    where: { deletedAt: null, economicNumber: { equals: economic, mode: "insensitive" } },
  });
  const exact = byEconomic.find((t) => t.companyId === carrierId) ?? (byEconomic.length === 1 ? byEconomic[0] : undefined);
  if (exact) return exact;
  if (plate) return prisma.trailer.findFirst({ where: { deletedAt: null, plate } });
  return null;
}

// --- Revisión previa -------------------------------------------------------------------

export interface CargoScreening {
  restricted: { match: RestrictedMatch; subject: string }[];
  expired: ExpiredItem[];
  carrierSuspended: boolean;
}

export async function screenCargo(args: {
  siteId: string;
  driverPersonId?: string | null;
  driverName: string;
  licenseNumber: string;
  licenseExpiresAt: Date | null;
  carrierId?: string | null;
  tractorVehicleId?: string | null;
  tractorPlate: string;
  trailerPlate?: string | null;
  companions?: { fullName: string; idNumber: string }[];
}): Promise<CargoScreening> {
  const now = new Date();
  const [rows, carrier, driver] = await Promise.all([
    restrictedRows(args.siteId),
    args.carrierId ? prisma.company.findUnique({ where: { id: args.carrierId }, include: { documents: { where: { deletedAt: null } } } }) : null,
    args.driverPersonId ? prisma.person.findUnique({ where: { id: args.driverPersonId }, include: { documents: { where: { deletedAt: null } } } }) : null,
  ]);
  const restricted: CargoScreening["restricted"] = [];
  const add = (subject: string, ms: RestrictedMatch[]) => ms.forEach((m) => restricted.push({ match: m, subject }));
  add(
    `Chofer ${args.driverName}`,
    matchRestricted(rows, { siteId: args.siteId, personId: args.driverPersonId, fullName: args.driverName, idNumber: args.licenseNumber, companyId: args.carrierId, companyRfc: carrier?.rfc }),
  );
  add(`Tracto ${args.tractorPlate}`, matchRestricted(rows, { siteId: args.siteId, vehicleId: args.tractorVehicleId, plate: args.tractorPlate }));
  if (args.trailerPlate) add(`Remolque ${args.trailerPlate}`, matchRestricted(rows, { siteId: args.siteId, plate: args.trailerPlate }));
  for (const c of args.companions ?? []) add(`Acompañante ${c.fullName}`, matchRestricted(rows, { siteId: args.siteId, fullName: c.fullName, idNumber: c.idNumber }));
  // Una misma empresa puede coincidir por el chofer y por sí misma: se deja una sola vez
  const seen = new Set<string>();
  const unique = restricted.filter((r) => (seen.has(r.match.entryId) ? false : (seen.add(r.match.entryId), true)));

  const expired: ExpiredItem[] = [];
  if (args.licenseExpiresAt && args.licenseExpiresAt <= now) expired.push({ label: "Licencia federal del chofer", expiredAt: args.licenseExpiresAt });
  if (driver) expired.push(...expiredFromDocs(driver.documents.filter((d) => d.type !== "FEDERAL_LICENSE"), "chofer", now));
  if (carrier) expired.push(...expiredFromDocs(carrier.documents.filter((d) => d.type !== "CONTRACT"), "transportista", now));
  return { restricted: unique, expired, carrierSuspended: carrier?.status === "SUSPENDED" };
}

// --- Entrada de carga --------------------------------------------------------------------

export async function registerCargoEntry(user: CurrentUser, input: CargoEntryInput): Promise<CargoEntryResult> {
  const prev = await existingCargoEntry(input.clientId);
  if (prev) return prev;
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "cargo.entry");
  const now = new Date();
  const rules = movementRules(input.movementCode);

  // Catálogos (C5): valores activos, del alcance del sitio y disponibles en la caseta
  const place = { siteId: cp.siteId, checkpointId: cp.id };
  const movements = await availableValues("tipos-movimiento", place);
  const movementValue = input.movementTypeId
    ? movements.find((m) => m.id === input.movementTypeId)
    : movements.find((m) => m.code === input.movementCode) ?? movements.find((m) => m.behavior === input.movementCode);
  if (!movementValue) throw new AccessError("El tipo de movimiento elegido no está disponible en esta caseta.");
  if ((movementValue.behavior ?? movementValue.code) !== input.movementCode) throw new AccessError("Tipo de movimiento inválido.");
  await assertValueAvailable("tipos-operacion", input.operationTypeId, place);
  // Catálogos de sistema (C6): solo tipos de sello y de remolque activos
  const [sealTypes, trailerTypes] = await Promise.all([systemOptions("tipo_sello", SEAL_TYPE_LABELS), systemOptions("tipo_remolque", TRAILER_TYPE_LABELS)]);
  if (input.seals.some((sl) => !sealTypes.some((t) => t.value === sl.type))) throw new AccessError("Hay un tipo de sello que ya no se usa en este sitio.");
  if (input.hasTrailer && input.trailer && !trailerTypes.some((t) => t.value === input.trailer!.type)) throw new AccessError("El tipo de remolque elegido ya no se usa.");
  for (const c of input.companions ?? []) await assertValueAvailable("tipos-identificacion", c.idTypeId, place);
  // Campos personalizados (C7), por comportamiento del movimiento
  const custom = await validateCustomFields("CARGO_ACCESS", place, input.customFields, { appliesTo: input.movementCode }).catch((e) => {
    throw e instanceof CustomFieldsError ? new AccessError(e.message) : e;
  });
  const [movement, operation] = await Promise.all([
    prisma.movementType.findFirst({ where: { id: movementValue.id } }),
    prisma.operationType.findFirst({ where: { id: input.operationTypeId, active: true } }),
  ]);
  if (!movement) throw new AccessError("Tipo de movimiento inválido.");
  if (!operation) throw new AccessError("Tipo de operación inválido.");
  if (rules.requiresTrailer && !input.hasTrailer) throw new AccessError(`${movement.name} requiere remolque.`);

  // Llamada a andén desde el patio pensión (D-064): la unidad debe haber salido del patio y ser la llamada
  const pensionCall = input.dockCallId
    ? await prisma.dockCall.findFirst({ where: { id: input.dockCallId, siteId: cp.siteId }, include: { dock: true, pensionStay: { include: { seals: true } } } })
    : null;
  if (input.dockCallId && !pensionCall) throw new AccessError("La llamada a andén no existe en este sitio.");
  if (pensionCall) {
    if (pensionCall.status !== "EN_ROUTE") {
      throw new AccessError(
        pensionCall.status === "ATTENDED" ? "Esta llamada ya se atendió con otra entrada." : pensionCall.status === "CANCELLED" ? "Embarques canceló esta llamada." : "La unidad no tiene salida del patio pensión: pide a la caseta del patio que le dé salida.",
      );
    }
    const ps = pensionCall.pensionStay;
    if (ps.tractorPlate && normalizePlate(ps.tractorPlate) !== normalizePlate(input.tractorPlate)) throw new AccessError(`Las placas no coinciden con la unidad llamada desde pensión (${ps.tractorEconomic ?? ps.tractorPlate}).`);
    if (ps.trailerEconomic && (!input.hasTrailer || input.trailer?.economic.toUpperCase() !== ps.trailerEconomic.toUpperCase())) {
      throw new AccessError(`El remolque no coincide con el llamado desde pensión (${ps.trailerEconomic}).`);
    }
  }

  const carrier = input.carrierCompanyId ? await prisma.company.findFirst({ where: { id: input.carrierCompanyId, deletedAt: null } }) : null;
  if (input.carrierCompanyId && !carrier) throw new AccessError("La empresa transportista no existe.");
  const carrierSnapshot = carrier ? (carrier.tradeName ?? carrier.legalName) : input.carrierName!.trim();

  // Unidad ya dentro
  const openTractor = await prisma.cargoAccess.findFirst({
    where: {
      status: { in: [...OPEN_STATUSES] },
      deletedAt: null,
      OR: [{ tractorPlate: input.tractorPlate }, ...(carrier ? [{ carrierCompanyId: carrier.id, tractorEconomic: input.tractorEconomic }] : [])],
    },
    include: { site: true },
  });
  const openLight = await prisma.vehicleAccess.findFirst({ where: { plate: input.tractorPlate, status: "OPEN", deletedAt: null }, include: { site: true } });
  const dupe = openTractor ?? openLight;
  if (dupe) {
    await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "DUPLICATE_ENTRY",
        severity: "HIGH",
        title: `Entrada duplicada de tracto ${input.tractorEconomic} (${input.tractorPlate})`,
        details: { tractorPlate: input.tractorPlate, tractorEconomic: input.tractorEconomic },
        cargoAccessId: openTractor?.id,
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type } }, tx);
    });
    throw new AccessError(`El tracto ${input.tractorEconomic} (${input.tractorPlate}) ya tiene una entrada abierta desde ${formatSiteTime(dupe.entryAt, dupe.site.timezone)} en ${dupe.site.name}.`);
  }

  // Remolque
  const trailer = input.hasTrailer && input.trailer ? await findTrailer(input.trailer.economic, input.trailer.plate, carrier?.id ?? null) : null;
  if (trailer) {
    if (trailer.yardStatus === "IN_YARD") throw new AccessError(`El remolque ${trailer.economicNumber} figura en patio; no puede entrar de nuevo. Revisa el inventario de patio.`);
    const busy = await prisma.cargoAccess.findFirst({ where: { entryTrailerId: trailer.id, status: { in: [...OPEN_STATUSES] }, deletedAt: null } });
    if (busy) throw new AccessError(`El remolque ${trailer.economicNumber} ya está dentro con otra unidad.`);
  }

  // Chofer
  const profile = await prisma.driverProfile.findFirst({ where: { licenseNumber: input.driver.licenseNumber }, include: { person: true } });
  const driverPerson = input.driver.personId
    ? await prisma.person.findFirst({ where: { id: input.driver.personId, deletedAt: null } })
    : (profile?.person ?? null);
  if (driverPerson) {
    const openDriver = await prisma.accessRecord.findFirst({ where: { personId: driverPerson.id, status: { in: [...OPEN_STATUSES] }, deletedAt: null }, include: { site: true } });
    if (openDriver) throw new AccessError(`${driverPerson.fullName} ya tiene una entrada abierta en ${openDriver.site.name}.`);
  }
  const licenseExpiresAt = new Date(`${input.driver.licenseExpiresAt}T12:00:00Z`);

  const tractorVehicle = await prisma.vehicle.findFirst({ where: { plate: input.tractorPlate, deletedAt: null }, orderBy: { updatedAt: "desc" } });
  const screening = await screenCargo({
    siteId: cp.siteId,
    driverPersonId: driverPerson?.id,
    driverName: input.driver.fullName,
    licenseNumber: input.driver.licenseNumber,
    licenseExpiresAt,
    carrierId: carrier?.id,
    tractorVehicleId: tractorVehicle?.id,
    tractorPlate: input.tractorPlate,
    trailerPlate: input.trailer?.plate || trailer?.plate,
    companions: input.companions,
  });

  let supervisorId: string | null = null;
  if (input.supervisor) supervisorId = await verifySupervisor(input.supervisor, cp.siteId, user.id);
  const decision = decideEntry(
    { restricted: screening.restricted.map((r) => ({ ...r.match, reason: `${r.subject} — ${r.match.reason}` })), expired: screening.expired, companySuspended: screening.carrierSuspended },
    !!supervisorId,
  );
  const restrictedHit = screening.restricted.length > 0;

  if (decision.kind === "needs_supervisor") {
    const alert = await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: restrictedHit ? "RESTRICTED_MATCH" : "EXPIRED_DOCUMENT",
        severity: restrictedHit ? "CRITICAL" : "HIGH",
        title: `${restrictedHit ? "Lista restringida" : "Documentos vencidos"}: tracto ${input.tractorEconomic} · ${input.driver.fullName}`,
        details: { reasons: decision.reasons, tractorPlate: input.tractorPlate, driver: input.driver.fullName, carrier: carrierSnapshot },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type, reasons: decision.reasons } }, tx);
      return a;
    });
    return { status: "needs_supervisor", reasons: decision.reasons, alertId: alert.id };
  }

  // Inspección de 17 puntos y sellos contra el embarque
  const outcome = inspectionOutcome(input.inspection.items);
  if (!outcome.complete) throw new AccessError("La inspección de 17 puntos está incompleta.");
  const shipment = input.shipmentCode ? await prisma.shipment.findUnique({ where: { siteId_code: { siteId: cp.siteId, code: input.shipmentCode } } }) : null;
  // Sellos esperados: los registrados (con foto) en el patio pensión; si no, los documentados del embarque.
  // El guardia los captura a ciegas (D-030): nunca se le muestran.
  const pensionSeals = pensionCall?.pensionStay.loaded ? pensionCall.pensionStay.seals.map((x) => x.number) : [];
  const expectedSeals = pensionSeals.length ? pensionSeals : shipment && shipment.documentedSeals.length && input.loadedOnEntry ? shipment.documentedSeals : null;
  const sealSource = pensionSeals.length ? "los registrados en el patio pensión" : `el embarque ${shipment?.code ?? ""}`;
  const sealCheck = expectedSeals ? compareSeals(expectedSeals, input.seals.map((s) => s.number)) : null;
  const documented = new Set((expectedSeals ?? []).map(normalizePlate));

  const deniedByList = decision.kind === "deny";
  const rejected = outcome.result === "REJECTED";
  const denied = deniedByList || rejected;
  const sealMismatch = !denied && sealCheck !== null && !sealCheck.matches;
  const blockedReason = sealMismatch
    ? `Sellos de entrada no coinciden con ${sealSource}${sealCheck!.missing.length ? ` · faltan: ${sealCheck!.missing.join(", ")}` : ""}${sealCheck!.unexpected.length ? ` · no documentados: ${sealCheck!.unexpected.join(", ")}` : ""}`
    : null;
  const denyReasons = [...(decision.kind === "deny" ? decision.reasons : []), ...(rejected ? [`Inspección de 17 puntos rechazada (puntos ${outcome.failed.join(", ")})`] : [])];

  const dockId = pensionCall?.dockId ?? input.dockId;
  const dock = dockId ? await prisma.dock.findFirst({ where: { id: dockId, siteId: cp.siteId, active: true, deletedAt: null } }) : null;
  if (dockId && !dock) throw new AccessError("El andén no existe en este sitio.");

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Catálogos: chofer, tracto, remolque y embarque (se crean o actualizan para autocompletar)
      let personId = driverPerson?.id ?? null;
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
        create: { personId, licenseNumber: input.driver.licenseNumber, licenseType: input.driver.licenseType, licenseExpiresAt },
        update: { licenseNumber: input.driver.licenseNumber, licenseType: input.driver.licenseType, licenseExpiresAt },
      });
      const tractor =
        tractorVehicle ??
        (await tx.vehicle.create({
          data: { category: "TRACTOR", plate: input.tractorPlate, plateState: input.tractorPlateState?.trim() || null, economicNumber: input.tractorEconomic, companyId: carrier?.id ?? null, vehicleType: "Tracto" },
        }));
      let trailerId = trailer?.id ?? null;
      if (input.hasTrailer && input.trailer) {
        if (trailer) {
          await tx.trailer.update({
            where: { id: trailer.id },
            data: { plate: input.trailer.plate || trailer.plate, type: input.trailer.type, containerNumber: input.trailer.containerNumber || null, currentSiteId: denied ? undefined : cp.siteId },
          });
        } else {
          const t = await tx.trailer.create({
            data: {
              economicNumber: input.trailer.economic,
              plate: input.trailer.plate || null,
              type: input.trailer.type,
              containerNumber: input.trailer.containerNumber || null,
              companyId: carrier?.id ?? null,
              currentSiteId: denied ? null : cp.siteId,
            },
          });
          trailerId = t.id;
        }
      }
      let shipmentId = shipment?.id ?? null;
      if (input.shipmentCode && !shipment) {
        const s = await tx.shipment.create({
          data: {
            siteId: cp.siteId,
            code: input.shipmentCode,
            customerRef: input.customerRef?.trim() || null,
            bolNumber: input.bolNumber?.trim() || null,
            operationTypeId: operation.id,
            documentedSeals: input.loadedOnEntry ? input.seals.map((x) => x.number) : [],
          },
        });
        shipmentId = s.id;
      }

      const ca = await tx.cargoAccess.create({
        data: {
          clientId: input.clientId,
          siteId: cp.siteId,
          driverPersonId: personId,
          driverName: input.driver.fullName,
          licenseNumber: input.driver.licenseNumber,
          licenseExpiresAt,
          carrierCompanyId: carrier?.id ?? null,
          carrierSnapshot,
          tractorVehicleId: tractor.id,
          tractorPlate: input.tractorPlate,
          tractorEconomic: input.tractorEconomic,
          entryTrailerId: trailerId,
          entryTrailerPlate: input.hasTrailer ? input.trailer?.plate || trailer?.plate || null : null,
          entryTrailerEconomic: input.hasTrailer ? input.trailer?.economic ?? null : null,
          containerNumber: input.hasTrailer ? input.trailer?.containerNumber || null : null,
          movementTypeId: movement.id,
          operationTypeId: operation.id,
          shipmentId,
          shipmentCode: input.shipmentCode || null,
          customerRef: input.customerRef?.trim() || shipment?.customerRef || null,
          bolNumber: input.bolNumber?.trim() || shipment?.bolNumber || null,
          loadedOnEntry: input.loadedOnEntry,
          dockId: denied ? null : (dock?.id ?? null),
          companions: encryptCompanions(input.companions) as unknown as Prisma.InputJsonValue,
          customFields: custom.values as Prisma.InputJsonObject,
          customFieldsVersion: custom.version,
          status: denied ? "DENIED" : sealMismatch ? "EXIT_BLOCKED" : "OPEN",
          blockedReason,
          entryAt: now,
          exitAt: denied ? now : null,
          entryCheckpointId: cp.id,
          exitCheckpointId: denied ? cp.id : null,
          entryUserId: user.id,
          exitUserId: denied ? user.id : null,
          notes: [input.notes?.trim(), denied ? `No ingresó: ${denyReasons.join("; ")}` : null].filter(Boolean).join("\n") || null,
        },
      });

      await saveSeals(tx, {
        cargoAccessId: ca.id,
        phase: "ENTRY",
        seals: input.seals,
        matches: (n) => (sealCheck ? documented.has(normalizePlate(n)) : null),
        userId: user.id,
        siteCode: cp.site.code,
      });
      await saveInspection(tx, { cargoAccessId: ca.id, phase: "ENTRY", inspection: input.inspection, result: outcome.result, userId: user.id, siteCode: cp.site.code });

      if (pensionCall) {
        const upd = await tx.dockCall.updateMany({
          where: { id: pensionCall.id, status: "EN_ROUTE" },
          data: denied
            ? { status: "CANCELLED", cancelledAt: now, cancelledById: user.id, cancelReason: "Entrada negada en la caseta de carga.", cargoAccessId: ca.id }
            : { status: "ATTENDED", attendedAt: now, cargoAccessId: ca.id },
        });
        if (upd.count !== 1) throw new AccessError("La llamada a andén acaba de atenderse en otra caseta.");
        await writeAudit(
          { userId: user.id, action: denied ? "DOCK_CALL_CANCELLED" : "DOCK_CALL_ATTENDED", entityType: "DockCall", entityId: pensionCall.id, after: { cargoAccessId: ca.id, dock: pensionCall.dock.code, sealsMatch: sealCheck?.matches ?? null } },
          tx,
        );
      }

      if (denied) {
        await storeEvidence(tx, { kind: "PERSON_PHOTO", entityType: "CargoAccess", entityId: ca.id, dataUrl: input.driver.photo, uploadedById: user.id, siteCode: cp.site.code });
        if (deniedByList) {
          await createAlert(tx, {
            siteId: cp.siteId,
            checkpointId: cp.id,
            type: "RESTRICTED_MATCH",
            severity: "CRITICAL",
            title: `Acceso negado por lista restringida: tracto ${input.tractorEconomic} · ${input.driver.fullName}`,
            details: { reasons: denyReasons },
            cargoAccessId: ca.id,
          });
        }
        if (rejected) {
          await createAlert(tx, {
            siteId: cp.siteId,
            checkpointId: cp.id,
            type: "INSPECTION_REJECTED",
            severity: "HIGH",
            title: `Inspección rechazada: tracto ${input.tractorEconomic} (${input.tractorPlate})`,
            details: { failedPoints: outcome.failed, phase: "ENTRY" },
            cargoAccessId: ca.id,
          });
        }
        await writeAudit({ userId: user.id, action: "ACCESS_DENIED", entityType: "CargoAccess", entityId: ca.id, after: { reasons: denyReasons, tractor: input.tractorEconomic } }, tx);
        return { ca, denied: true };
      }

      // Chofer y acompañantes cuentan como personas dentro (D-020)
      const driverRec = await tx.accessRecord.create({
        data: {
          clientId: crypto.randomUUID(),
          siteId: cp.siteId,
          personType: "DRIVER",
          personId,
          fullNameSnapshot: input.driver.fullName,
          companyId: carrier?.id ?? null,
          companySnapshot: carrierSnapshot,
          idTypeId: DRIVER_ID_TYPE,
          idNumber: input.driver.licenseNumber,
          accessLevelId: CARRIER_LEVEL,
          cargoAccessId: ca.id,
          status: "OPEN",
          entryAt: now,
          entryCheckpointId: cp.id,
          entryUserId: user.id,
        },
      });
      await storeEvidence(tx, { kind: "PERSON_PHOTO", entityType: "AccessRecord", entityId: driverRec.id, dataUrl: input.driver.photo, uploadedById: user.id, siteCode: cp.site.code });
      for (const c of input.companions) {
        await tx.accessRecord.create({
          data: {
            clientId: crypto.randomUUID(),
            siteId: cp.siteId,
            personType: "DRIVER",
            fullNameSnapshot: c.fullName,
            companyId: carrier?.id ?? null,
            companySnapshot: carrierSnapshot,
            idTypeId: c.idTypeId,
            idNumber: normalizePlate(c.idNumber),
            accessLevelId: CARRIER_LEVEL,
            cargoAccessId: ca.id,
            status: "OPEN",
            entryAt: now,
            entryCheckpointId: cp.id,
            entryUserId: user.id,
            notes: "Acompañante en cabina",
          },
        });
      }

      if (supervisorId) {
        const type = restrictedHit ? "RESTRICTED_OVERRIDE" : "EXPIRED_DOCUMENT_OVERRIDE";
        const auth = await tx.exceptionAuthorization.create({
          data: { siteId: cp.siteId, type, entityType: "CargoAccess", entityId: ca.id, justification: input.supervisor!.justification.trim(), requestedById: user.id, grantedById: supervisorId },
        });
        if (input.alertId) {
          await tx.alert.updateMany({
            where: { id: input.alertId, siteId: cp.siteId, status: "OPEN" },
            data: { cargoAccessId: ca.id, status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: supervisorId },
          });
        }
        await writeAudit({ userId: supervisorId, action: "EXCEPTION_AUTHORIZED", entityType: "ExceptionAuthorization", entityId: auth.id, after: { type, cargoAccessId: ca.id, requestedBy: user.id } }, tx);
      }

      if (sealMismatch) {
        const a = await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "SEAL_MISMATCH",
          severity: "CRITICAL",
          title: `Sello de entrada no coincide: tracto ${input.tractorEconomic} / ${pensionSeals.length ? "patio pensión" : shipment!.code}`,
          details: { phase: "ENTRY", source: pensionSeals.length ? "PENSION" : "SHIPMENT", expected: expectedSeals, actual: input.seals.map((s) => s.number), missing: sealCheck!.missing, unexpected: sealCheck!.unexpected },
          cargoAccessId: ca.id,
        });
        await writeAudit({ userId: user.id, action: "EXIT_BLOCKED", entityType: "CargoAccess", entityId: ca.id, after: { reason: blockedReason, alertId: a.id } }, tx);
      }

      await writeAudit(
        {
          userId: user.id,
          action: "ACCESS_ENTRY",
          entityType: "CargoAccess",
          entityId: ca.id,
          after: {
            tractor: `${input.tractorEconomic} / ${input.tractorPlate}`,
            trailer: input.hasTrailer ? input.trailer?.economic : null,
            movement: movement.code,
            operation: operation.code,
            shipment: input.shipmentCode ?? null,
            seals: input.seals.map((s) => s.number),
            inspection: outcome.result,
            checkpoint: cp.code,
            supervisorId,
            dockCallId: pensionCall?.id ?? null,
          },
        },
        tx,
      );
      return { ca, denied: false };
    }, TX_OPTIONS);

    if (result.denied) return { status: "denied", cargoAccessId: result.ca.id, reasons: denyReasons };
    const label = `${input.tractorEconomic} (${input.tractorPlate})${input.hasTrailer ? ` con remolque ${input.trailer?.economic}` : ""}`;
    if (sealMismatch) {
      return {
        status: "blocked",
        cargoAccessId: result.ca.id,
        message: `Entrada registrada con SALIDA BLOQUEADA: ${label}`,
        reasons: [blockedReason!, "Se generó alerta crítica. Solo un supervisor puede liberar la unidad."],
      };
    }
    const warnings: string[] = [];
    if (licenseExpiresAt.getTime() - now.getTime() < 30 * 86_400_000) warnings.push(`La licencia federal vence el ${formatSiteDate(licenseExpiresAt, cp.site.timezone)}.`);
    if (rules.usesDock && !dock) warnings.push("Asigna andén cuando esté disponible.");
    return { status: "ok", cargoAccessId: result.ca.id, message: `Entrada registrada: tracto ${label} · ${movement.name}`, warnings };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("clientId")) return (await existingCargoEntry(input.clientId))!;
    if (u?.includes("tractor")) throw new AccessError(`El tracto ${input.tractorEconomic} acaba de registrarse en otra caseta.`);
    if (u?.includes("entry_trailer")) throw new AccessError("El remolque acaba de registrarse con otra unidad.");
    if (u?.includes("person")) throw new AccessError(`${input.driver.fullName} ya tiene una entrada abierta.`);
    if (u?.includes("licenseNumber")) throw new AccessError("Esa licencia federal está registrada a nombre de otra persona.");
    if (u?.includes("economicNumber")) throw new AccessError("Ese económico de remolque ya existe para el transportista; selecciónalo del catálogo.");
    throw e;
  }
}

// --- Andén --------------------------------------------------------------------------------

export async function dockAction(user: CurrentUser, input: DockActionInput): Promise<{ message: string }> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  const ca = await prisma.cargoAccess.findFirst({
    where: { id: input.cargoAccessId, siteId: cp.siteId, deletedAt: null },
    include: { movementType: true, dock: true, seals: { where: { phase: "LOADING" } } },
  });
  if (!ca) throw new AccessError("No se encontró la unidad en este sitio.");
  if (ca.status !== "OPEN" && ca.status !== "EXIT_BLOCKED") throw new AccessError("La unidad ya no está dentro.");
  await assertCheckpointActions(user, cp, "cargo.dock");
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    if (input.action === "assign") {
      const dock = await tx.dock.findFirst({ where: { id: input.dockId, siteId: cp.siteId, active: true, deletedAt: null } });
      if (!dock) throw new AccessError("El andén no existe en este sitio.");
      const busy = await tx.cargoAccess.findFirst({
        where: { dockId: dock.id, id: { not: ca.id }, status: { in: [...OPEN_STATUSES] }, dockArrivalAt: { not: null }, dockReleasedAt: null, deletedAt: null },
      });
      if (busy) throw new AccessError(`${dock.name} está ocupado por el tracto ${busy.tractorEconomic ?? busy.tractorPlate}.`);
      await tx.cargoAccess.update({ where: { id: ca.id }, data: { dockId: dock.id } });
      await writeAudit({ userId: user.id, action: "DOCK_UPDATE", entityType: "CargoAccess", entityId: ca.id, before: { dock: ca.dock?.code ?? null }, after: { dock: dock.code } }, tx);
      return { message: `Andén asignado: ${dock.name}` };
    }
    if (input.action === "arrive") {
      if (!ca.dockId) throw new AccessError("Asigna primero el andén.");
      if (ca.dockArrivalAt) return { message: "La llegada a andén ya estaba registrada." };
      await tx.cargoAccess.update({ where: { id: ca.id }, data: { dockArrivalAt: now } });
      await writeAudit({ userId: user.id, action: "DOCK_UPDATE", entityType: "CargoAccess", entityId: ca.id, after: { dockArrivalAt: now.toISOString() } }, tx);
      return { message: `Llegada a ${ca.dock?.name ?? "andén"} registrada.` };
    }
    // Liberación de andén: en una carga se registran los sellos colocados
    if (!ca.dockArrivalAt) throw new AccessError("Registra primero la llegada a andén.");
    if (ca.dockReleasedAt) return { message: "La liberación de andén ya estaba registrada." };
    const isLoad = movementBehavior(ca.movementType) === "LOAD";
    if (isLoad && input.loadingSeals.length === 0) throw new AccessError("Captura los sellos colocados al terminar la carga.");
    if (!isLoad && input.loadingSeals.length) throw new AccessError("Solo se registran sellos de carga en movimientos de carga.");
    await tx.cargoAccess.update({ where: { id: ca.id }, data: { dockReleasedAt: now } });
    await saveSeals(tx, { cargoAccessId: ca.id, phase: "LOADING", seals: input.loadingSeals, matches: () => null, userId: user.id, siteCode: cp.site.code });
    if (isLoad && ca.shipmentId) {
      // Los sellos colocados quedan como los documentados del embarque
      await tx.shipment.update({ where: { id: ca.shipmentId }, data: { documentedSeals: input.loadingSeals.map((s) => s.number) } });
    }
    await writeAudit(
      { userId: user.id, action: "DOCK_UPDATE", entityType: "CargoAccess", entityId: ca.id, after: { dockReleasedAt: now.toISOString(), loadingSeals: input.loadingSeals.map((s) => s.number) } },
      tx,
    );
    return { message: isLoad ? `Unidad liberada de andén con ${input.loadingSeals.length} sello(s).` : "Unidad liberada de andén." };
  }, TX_OPTIONS);
}

// --- Salida de carga -------------------------------------------------------------------------

/** Sellos con los que quedó un remolque en patio (los de carga o, si no hubo, los de entrada). */
async function yardTrailerSeals(arrivalCargoAccessId: string | null, loaded: boolean): Promise<string[] | null> {
  if (!loaded || !arrivalCargoAccessId) return null;
  const seals = await prisma.seal.findMany({ where: { cargoAccessId: arrivalCargoAccessId, phase: { in: ["LOADING", "ENTRY"] } } });
  const loading = seals.filter((s) => s.phase === "LOADING").map((s) => s.number);
  return loading.length ? loading : seals.map((s) => s.number);
}

export async function registerCargoExit(user: CurrentUser, input: CargoExitInput): Promise<CargoExitResult> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  const ca = await prisma.cargoAccess.findFirst({
    where: { id: input.cargoAccessId, deletedAt: null },
    include: { movementType: true, operationType: true, seals: true, entryTrailer: true, occupants: { where: { status: "OPEN", deletedAt: null } } },
  });
  if (!ca || ca.siteId !== cp.siteId) throw new AccessError("No se encontró la unidad en este sitio.");
  if (ca.status === "CLOSED") return { status: "ok", message: `La salida del tracto ${ca.tractorEconomic ?? ca.tractorPlate} ya estaba registrada.`, warnings: [] };
  if (ca.status === "DENIED") throw new AccessError("Esta unidad no ingresó.");
  // La salida cierra lo abierto; enganchar un remolque del patio es una operación nueva (drop & hook)
  await assertCheckpointActions(user, cp, "cargo.exit", { openedAt: ca.entryAt });
  if (input.trailerMode === "yard") await assertCheckpointActions(user, cp, "cargo.yard");
  if (input.trailerMode === "same" && !ca.entryTrailerId && !ca.entryTrailerEconomic) throw new AccessError("La unidad entró sin remolque; elige «sin remolque» o engancha uno del patio.");

  const yard =
    input.trailerMode === "yard"
      ? await prisma.yardStay.findFirst({ where: { id: input.yardStayId!, siteId: cp.siteId, status: "IN_YARD" }, include: { trailer: true } })
      : null;
  if (input.trailerMode === "yard" && !yard) throw new AccessError("El remolque seleccionado ya no está en patio.");

  // Validaciones que bloquean la salida
  const blockReasons: string[] = [];
  if (ca.status === "EXIT_BLOCKED") blockReasons.push(ca.blockedReason ?? "Unidad con salida bloqueada.");
  const loadingSeals = ca.seals.filter((s) => s.phase === "LOADING").map((s) => s.number);
  const entrySeals = ca.seals.filter((s) => s.phase === "ENTRY").map((s) => s.number);
  const expected =
    input.trailerMode === "none"
      ? null
      : expectedExitSeals({
          movement: movementBehavior(ca.movementType),
          loadingSeals,
          entrySeals,
          loadedOnEntry: ca.loadedOnEntry,
          sameTrailer: input.trailerMode === "same",
          hookedTrailerSeals: yard ? await yardTrailerSeals(yard.arrivalCargoAccessId, yard.loaded) : null,
        });
  const actual = input.seals.map((s) => s.number);
  const cmp = expected ? compareSeals(expected, actual) : null;
  if (cmp && !cmp.matches) {
    blockReasons.push(
      // Al guardia no se le muestran los números esperados (solo cuántos faltan): el detalle queda en la alerta
      `Sellos de salida no coinciden${cmp.missing.length ? ` · ${cmp.missing.length} sello(s) registrado(s) no presente(s)` : ""}${cmp.unexpected.length ? ` · capturados que no corresponden: ${cmp.unexpected.join(", ")}` : ""}`,
    );
  }
  if (input.trailerMode === "same" && movementBehavior(ca.movementType) === "LOAD" && input.loadedOnExit && loadingSeals.length === 0) {
    blockReasons.push("No hay sellos de carga registrados en andén para esta unidad.");
  }
  const outcome = input.inspection ? inspectionOutcome(input.inspection.items) : null;
  if (outcome && !outcome.complete) throw new AccessError("La inspección de salida está incompleta.");
  if (outcome?.result === "REJECTED") blockReasons.push(`Inspección de salida rechazada (puntos ${outcome.failed.join(", ")})`);

  let supervisorId: string | null = null;
  // Liberación remota previa (desde alertas o monitor): cubre el siguiente intento de salida
  const remoteAuth =
    blockReasons.length && !input.supervisor && ca.releaseAuthorizationId
      ? await prisma.exceptionAuthorization.findFirst({ where: { id: ca.releaseAuthorizationId, entityType: "CargoAccess", entityId: ca.id, type: "SEAL_RELEASE" } })
      : null;
  if (blockReasons.length && input.supervisor) supervisorId = await verifySupervisor(input.supervisor, cp.siteId, user.id, "seal.release");
  else if (remoteAuth) supervisorId = remoteAuth.grantedById;
  const releaseJustification = input.supervisor?.justification.trim() ?? remoteAuth?.justification ?? "";
  const expectedSet = new Set((expected ?? []).map(normalizePlate));
  const alreadyExit = new Set(ca.seals.filter((s) => s.phase === "EXIT").map((s) => normalizePlate(s.number)));
  const newExitSeals = input.seals.filter((s) => !alreadyExit.has(normalizePlate(s.number)));
  const matches = (n: string) => (expected ? expectedSet.has(normalizePlate(n)) : null);
  const name = `${ca.tractorEconomic ?? ca.tractorPlate}`;
  const now = new Date();

  // Bloqueo: se guardan los sellos capturados, se marca la unidad y se alerta (una vez por bloqueo)
  if (blockReasons.length && !supervisorId) {
    const alertId = await prisma.$transaction(async (tx) => {
      await saveSeals(tx, { cargoAccessId: ca.id, phase: "EXIT", seals: newExitSeals, matches, userId: user.id, siteCode: cp.site.code });
      if (input.inspection && outcome?.result === "REJECTED") {
        const already = await tx.inspection.findFirst({ where: { cargoAccessId: ca.id, phase: "EXIT", result: "REJECTED" } });
        if (!already) await saveInspection(tx, { cargoAccessId: ca.id, phase: "EXIT", inspection: input.inspection, result: "REJECTED", userId: user.id, siteCode: cp.site.code });
      }
      const reason = blockReasons.join(" · ");
      await tx.cargoAccess.update({ where: { id: ca.id }, data: { status: "EXIT_BLOCKED", blockedReason: reason.slice(0, 1000) } });
      const open = await tx.alert.findFirst({
        where: { cargoAccessId: ca.id, status: "OPEN", type: { in: ["SEAL_MISMATCH", "INSPECTION_REJECTED"] } },
        orderBy: { createdAt: "desc" },
      });
      if (open && ca.status === "EXIT_BLOCKED") return open.id;
      const sealProblem = (cmp && !cmp.matches) || blockReasons.some((r) => r.includes("sellos"));
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: sealProblem || ca.status === "EXIT_BLOCKED" ? "SEAL_MISMATCH" : "INSPECTION_REJECTED",
        severity: sealProblem || ca.status === "EXIT_BLOCKED" ? "CRITICAL" : "HIGH",
        title: `Salida bloqueada: tracto ${name}${ca.shipmentCode ? ` / ${ca.shipmentCode}` : ""}`,
        details: { phase: "EXIT", expected, actual, reasons: blockReasons },
        cargoAccessId: ca.id,
      });
      await writeAudit({ userId: user.id, action: "EXIT_BLOCKED", entityType: "CargoAccess", entityId: ca.id, after: { reasons: blockReasons, alertId: a.id, expected, actual } }, tx);
      return a.id;
    }, TX_OPTIONS);
    return { status: "blocked", reasons: blockReasons, alertId };
  }

  const exitTrailer = input.trailerMode === "same" ? ca.entryTrailer : input.trailerMode === "yard" ? yard!.trailer : null;
  const dropsEntryTrailer = input.trailerMode !== "same" && !!ca.entryTrailerId;
  const warnings: string[] = [];

  try {
    await prisma.$transaction(async (tx) => {
      const upd = await tx.cargoAccess.updateMany({
        where: { id: ca.id, status: { in: ["OPEN", "EXIT_BLOCKED"] } },
        data: {
          status: "CLOSED",
          blockedReason: null,
          releaseAuthorizationId: null,
          exitAt: now,
          exitCheckpointId: cp.id,
          exitUserId: user.id,
          exitTrailerId: exitTrailer?.id ?? null,
          exitTrailerPlate: input.trailerMode === "same" ? ca.entryTrailerPlate : (exitTrailer?.plate ?? null),
          exitTrailerEconomic: input.trailerMode === "same" ? ca.entryTrailerEconomic : (exitTrailer?.economicNumber ?? null),
          containerNumber: ca.containerNumber ?? exitTrailer?.containerNumber ?? null,
          loadedOnExit: input.loadedOnExit,
          dockReleasedAt: ca.dockArrivalAt && !ca.dockReleasedAt ? now : undefined,
          notes: input.notes?.trim() ? [ca.notes, `Salida: ${input.notes.trim()}`].filter(Boolean).join("\n") : ca.notes,
        },
      });
      if (upd.count === 0) throw new AccessError("Otra caseta acaba de registrar la salida de esta unidad.");

      await saveSeals(tx, { cargoAccessId: ca.id, phase: "EXIT", seals: newExitSeals, matches, userId: user.id, siteCode: cp.site.code });
      if (input.inspection && outcome) {
        await saveInspection(tx, { cargoAccessId: ca.id, phase: "EXIT", inspection: input.inspection, result: outcome.result, userId: user.id, siteCode: cp.site.code });
      }

      // Patio: deja el remolque con el que entró y/o engancha uno
      if (dropsEntryTrailer) {
        const loaded = input.droppedLoaded ?? (movementBehavior(ca.movementType) === "UNLOAD" ? false : movementBehavior(ca.movementType) === "LOAD" ? loadingSeals.length > 0 : ca.loadedOnEntry);
        await tx.yardStay.create({
          data: {
            siteId: cp.siteId,
            trailerId: ca.entryTrailerId!,
            loaded,
            operationTypeId: loaded ? ca.operationTypeId : null,
            location: input.dropLocation?.trim() || null,
            status: "IN_YARD",
            arrivedAt: now,
            arrivalCargoAccessId: ca.id,
          },
        });
        await tx.trailer.update({ where: { id: ca.entryTrailerId! }, data: { yardStatus: "IN_YARD", currentSiteId: cp.siteId } });
        await writeAudit({ userId: user.id, action: "YARD_UPDATE", entityType: "Trailer", entityId: ca.entryTrailerId!, after: { status: "IN_YARD", loaded, location: input.dropLocation ?? null, cargoAccessId: ca.id } }, tx);
      }
      if (yard) {
        const hooked = await tx.yardStay.updateMany({ where: { id: yard.id, status: "IN_YARD" }, data: { status: "DEPARTED", departedAt: now, departureCargoAccessId: ca.id } });
        if (hooked.count === 0) throw new AccessError("El remolque del patio acaba de salir con otra unidad.");
        await tx.trailer.update({ where: { id: yard.trailerId }, data: { yardStatus: "DEPARTED", currentSiteId: null } });
        await writeAudit({ userId: user.id, action: "YARD_UPDATE", entityType: "Trailer", entityId: yard.trailerId, after: { status: "DEPARTED", cargoAccessId: ca.id } }, tx);
      }
      if (input.trailerMode === "same" && ca.entryTrailerId) {
        await tx.trailer.update({ where: { id: ca.entryTrailerId }, data: { currentSiteId: null } });
      }

      // Chofer y acompañantes salen con la unidad
      await tx.accessRecord.updateMany({
        where: { cargoAccessId: ca.id, status: "OPEN", deletedAt: null },
        data: { status: "CLOSED", exitAt: now, exitCheckpointId: cp.id, exitUserId: user.id },
      });

      if (supervisorId) {
        const auth =
          remoteAuth ??
          (await tx.exceptionAuthorization.create({
            data: { siteId: cp.siteId, type: "SEAL_RELEASE", entityType: "CargoAccess", entityId: ca.id, justification: releaseJustification, requestedById: user.id, grantedById: supervisorId },
          }));
        await tx.alert.updateMany({
          where: { cargoAccessId: ca.id, status: { in: ["OPEN", "ACKNOWLEDGED"] }, type: { in: ["SEAL_MISMATCH", "INSPECTION_REJECTED"] } },
          data: { status: "RESOLVED", resolvedAt: now, resolvedById: supervisorId, resolution: releaseJustification },
        });
        await writeAudit(
          {
            userId: supervisorId,
            action: "EXIT_RELEASED",
            entityType: "CargoAccess",
            entityId: ca.id,
            after: { authorizationId: auth.id, reasons: blockReasons, requestedBy: user.id, remote: !!remoteAuth },
          },
          tx,
        );
      }

      await writeAudit(
        {
          userId: user.id,
          action: "ACCESS_EXIT",
          entityType: "CargoAccess",
          entityId: ca.id,
          before: { status: ca.status },
          after: {
            status: "CLOSED",
            checkpoint: cp.code,
            trailerMode: input.trailerMode,
            exitTrailer: exitTrailer?.economicNumber ?? null,
            droppedTrailer: dropsEntryTrailer ? ca.entryTrailerEconomic : null,
            loadedOnExit: input.loadedOnExit,
            seals: actual,
            expectedSeals: expected,
            released: !!supervisorId,
          },
        },
        tx,
      );
    }, TX_OPTIONS);
  } catch (e) {
    if (uniqueViolation(e)?.includes("trailer")) throw new AccessError("Conflicto con el inventario de patio; actualiza la pantalla e intenta de nuevo.");
    throw e;
  }

  if (dropsEntryTrailer) warnings.push(`Remolque ${ca.entryTrailerEconomic} quedó en patio${input.dropLocation ? ` (${input.dropLocation})` : ""}.`);
  if (supervisorId) warnings.push("Salida liberada por supervisor; quedó registrada en auditoría.");
  return {
    status: "ok",
    message: `Salida registrada: tracto ${name}${exitTrailer ? ` con remolque ${exitTrailer.economicNumber}` : input.trailerMode === "same" && ca.entryTrailerEconomic ? ` con remolque ${ca.entryTrailerEconomic}` : " sin remolque"}`,
    warnings,
  };
}

// --- Patio --------------------------------------------------------------------------------------

export async function updateYardLocation(user: CurrentUser, yardStayId: string, location: string): Promise<void> {
  const stay = await prisma.yardStay.findFirst({ where: { id: yardStayId, status: "IN_YARD" } });
  if (!stay) throw new AccessError("El remolque ya no está en patio.");
  const cps = user.checkpointIds.length ? await prisma.checkpoint.findMany({ where: { id: { in: user.checkpointIds } } }) : [];
  const allowed = user.checkpointIds.length ? cps.some((c) => c.siteId === stay.siteId) : user.siteIds === null || user.siteIds.includes(stay.siteId);
  if (!allowed) throw new AccessError("No tienes acceso a este sitio.");
  await assertSiteActions(user, stay.siteId, "cargo.yard");
  await prisma.$transaction(async (tx) => {
    await tx.yardStay.update({ where: { id: stay.id }, data: { location } });
    await writeAudit({ userId: user.id, action: "YARD_UPDATE", entityType: "YardStay", entityId: stay.id, before: { location: stay.location }, after: { location } }, tx);
  });
}


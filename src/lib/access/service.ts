import "server-only";
import { resolveEmployeeCode } from "./badges";
import { notifyLive } from "@/lib/realtime/notify";
import { Prisma, type AlertSeverity, type AlertType, type PersonType } from "@prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { burnPasswordCheck, verifyPassword } from "@/lib/auth/password";
import { consumeTotp } from "@/lib/auth/mfa";
import { mfaRequiredForRole } from "@/lib/auth/mfa-policy";
import type { CurrentUser } from "@/lib/auth/session";
import { canAccessSite } from "@/lib/rbac/scope";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import { rateLimit, rateLimitReset } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { DOCUMENT_TYPE, PERSON_TYPE } from "@/lib/labels";
import { formatSiteTime } from "@/lib/time";
import { sendMailInBackground } from "@/lib/mail";
import { storeEvidence } from "@/lib/storage";
import {
  decideEntry,
  isOutsideHours,
  matchRestricted,
  normalizeCode,
  type EntryScreening,
  type ExpiredItem,
  type RestrictedRow,
} from "./rules";
import { clampExitTime } from "@/lib/offline/rules";
import { maskTail } from "@/lib/mask";
import { uniqueViolationTarget } from "@/lib/db-errors";
import type { EmployeeEntryInput, ExitInput, ExternalEntryInput, SupervisorInput } from "./schemas";
import { recordCrossSiteDenied } from "@/lib/security/anomalies";
import { log } from "@/lib/log";
import { assertCheckpointActions, enabledAt } from "@/lib/modules/guards";

import { AccessError } from "./errors";
import { assertValueAvailable } from "@/lib/catalogs/values";
import { CustomFieldsError, validateCustomFields } from "@/lib/custom-fields/service";
export { AccessError };

export type EntryResult =
  | { status: "ok"; recordId: string; message: string; warnings: string[] }
  | { status: "denied"; recordId: string; reasons: string[] }
  | { status: "needs_supervisor"; reasons: string[]; alertId: string };

export const OPEN_STATUSES = ["OPEN", "EXIT_BLOCKED"] as const;
export const TX_OPTIONS = { timeout: 20_000, maxWait: 10_000 } as const;

/** Datos de sincronización de un registro capturado sin conexión (D-048). */
export interface SyncOptions {
  /** Hora real de captura en el dispositivo (ya validada con capturedAtError). */
  capturedAt?: Date;
}

/** Hora del evento y marca de sincronización (null si se registró en línea). */
function eventTime(opts: SyncOptions): { at: Date; synced: Date | null } {
  const now = new Date();
  return opts.capturedAt ? { at: opts.capturedAt, synced: now } : { at: now, synced: null };
}

// --- Casetas ---------------------------------------------------------------------

/** Casetas en las que el usuario puede operar: las asignadas o, si no tiene, las de sus sitios. */
export async function availableCheckpoints(user: CurrentUser) {
  return prisma.checkpoint.findMany({
    where: {
      active: true,
      deletedAt: null,
      ...(user.checkpointIds.length
        ? { id: { in: user.checkpointIds } }
        : user.siteIds === null
          ? {}
          : { siteId: { in: user.siteIds } }),
    },
    include: { site: true },
    orderBy: [{ site: { name: "asc" } }, { code: "asc" }],
  });
}

export async function resolveCheckpoint(user: CurrentUser, checkpointId: string) {
  const cp = await prisma.checkpoint.findFirst({
    where: { id: checkpointId, active: true, deletedAt: null },
    include: { site: true },
  });
  if (!cp) throw new AccessError("La caseta no existe o está inactiva.");
  const allowed = user.checkpointIds.length ? user.checkpointIds.includes(cp.id) : canAccessSite(user, cp.siteId);
  if (!allowed) {
    if (!canAccessSite(user, cp.siteId)) await recordCrossSiteDenied(user, cp.siteId, "checkpoint"); // otro sitio: anomalía
    throw new AccessError("No estás asignado a esta caseta.");
  }
  return cp;
}

// --- Autorización de supervisor ----------------------------------------------------

/**
 * Verifica en caseta las credenciales del supervisor que autoriza una excepción.
 * `permission` es el permiso que debe tener (por defecto, autorizar excepciones).
 */
export async function verifySupervisor(
  sup: SupervisorInput,
  siteId: string,
  requestedById: string,
  permission: "exception.authorize" | "seal.release" | "shift.handover" = "exception.authorize",
): Promise<string> {
  const username = sup.username.trim().toLowerCase();
  const rlKey = `supauth:${siteId}:${username}`;
  const rl = await rateLimit(rlKey, 5, 15 * 60);
  if (!rl.allowed) throw new AccessError("Demasiados intentos de autorización. Espera unos minutos.");
  const fail = async (reason: string, userId?: string) => {
    await writeAudit({
      userId: requestedById,
      action: "SUPERVISOR_AUTH_FAILED",
      entityType: "User",
      entityId: userId ?? null,
      after: { username, reason, siteId },
    });
    throw new AccessError("Credenciales de supervisor inválidas o sin permiso para autorizar en este sitio.");
  };
  const u = await prisma.user.findFirst({
    where: { OR: [{ username }, { email: username }], deletedAt: null, active: true },
    include: { role: { include: { permissions: { include: { permission: true } } } }, sites: true },
  });
  // Siempre se calcula Argon2 para que el tiempo no revele cuentas (SEC-009)
  const valid = u ? await verifyPassword(u.passwordHash, sup.password) : await burnPasswordCheck(sup.password);
  if (!u) return fail("unknown_user");
  if (u.lockedUntil && u.lockedUntil > new Date()) return fail("locked", u.id);
  if (!valid) return fail("bad_password", u.id);
  // Segundo factor (SEC-007): con TOTP inscrito siempre se exige (anti-repetición). Un rol que
  // exige MFA no autoriza en caseta sin TOTP (la passkey no se puede usar en la tableta ajena).
  if (u.totpEnabled && u.totpSecret) {
    if (!sup.totp || !(await consumeTotp(u, sup.totp))) return fail("bad_totp", u.id);
  } else if (mfaRequiredForRole(u.role.key)) {
    return fail("mfa_not_enrolled", u.id);
  }
  const hasPerm = u.role.permissions.some((rp) => rp.permission.key === permission);
  const inSite = ORG_WIDE_ROLES.has(u.role.key) || u.sites.some((s) => s.siteId === siteId);
  if (!hasPerm || !inSite) return fail("no_permission", u.id);
  await rateLimitReset(rlKey);
  return u.id;
}

// --- Revisión previa (lista restringida, documentos) ------------------------------------

/** Entradas de la lista restringida que pueden aplicar al sitio (personas, empresas y vehículos). */
export async function restrictedRows(siteId: string): Promise<RestrictedRow[]> {
  return prisma.restrictedEntry.findMany({
    where: { deletedAt: null, OR: [{ siteId: null }, { siteId }] },
  });
}

/** Documentos cuyo último vigente ya venció (si se renovó, el anterior no cuenta). */
export function expiredFromDocs(docs: { type: string; expiresAt: Date | null }[], owner: string, now: Date): ExpiredItem[] {
  const latest = new Map<string, Date>();
  for (const d of docs) {
    if (!d.expiresAt) continue;
    const prev = latest.get(d.type);
    if (!prev || d.expiresAt > prev) latest.set(d.type, d.expiresAt);
  }
  return [...latest.entries()]
    .filter(([, at]) => at <= now)
    .map(([type, at]) => ({ label: `${DOCUMENT_TYPE[type] ?? type} (${owner})`, expiredAt: at }));
}

export async function screenPerson(args: {
  siteId: string;
  personType: PersonType;
  personId?: string | null;
  fullName?: string | null;
  idNumber?: string | null;
  companyId?: string | null;
}): Promise<EntryScreening> {
  const now = new Date();
  const [rows, person, company] = await Promise.all([
    restrictedRows(args.siteId),
    args.personId
      ? prisma.person.findUnique({ where: { id: args.personId }, include: { documents: { where: { deletedAt: null } } } })
      : null,
    args.companyId
      ? prisma.company.findUnique({ where: { id: args.companyId }, include: { documents: { where: { deletedAt: null } } } })
      : null,
  ]);
  const restricted = matchRestricted(rows, {
    siteId: args.siteId,
    personId: args.personId,
    fullName: args.fullName,
    idNumber: args.idNumber,
    companyId: args.companyId,
    companyRfc: company?.rfc,
  });
  const expired: ExpiredItem[] = [];
  if (person) {
    expired.push(...expiredFromDocs(person.documents, "persona", now));
    if (person.accessValidUntil && person.accessValidUntil <= now) {
      expired.push({ label: "Vigencia de acceso", expiredAt: person.accessValidUntil });
    }
  }
  // Contratistas y proveedores: documentos de su empresa (REPSE, IMSS, póliza...)
  if (company && (args.personType === "CONTRACTOR" || args.personType === "SUPPLIER")) {
    expired.push(...expiredFromDocs(company.documents.filter((d) => d.type !== "CONTRACT"), "empresa", now));
  }
  return { restricted, expired, companySuspended: company?.status === "SUSPENDED" };
}

// --- Utilidades internas ------------------------------------------------------------

export async function createAlert(
  tx: Tx,
  a: {
    siteId: string;
    checkpointId: string;
    type: AlertType;
    severity: AlertSeverity;
    title: string;
    details?: Record<string, unknown>;
    accessRecordId?: string;
    vehicleAccessId?: string;
    cargoAccessId?: string;
  },
) {
  const alert = await tx.alert.create({
    data: {
      siteId: a.siteId,
      checkpointId: a.checkpointId,
      type: a.type,
      severity: a.severity,
      title: a.title,
      details: (a.details ?? {}) as Prisma.InputJsonValue,
      accessRecordId: a.accessRecordId,
      vehicleAccessId: a.vehicleAccessId,
      cargoAccessId: a.cargoAccessId,
    },
  });
  await notifyLive(tx, { action: "ALERT_CREATED", entityType: "Alert", entityId: alert.id, siteId: a.siteId });
  return alert;
}

export function localHHMM(date: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

export function uniqueViolation(e: unknown): string | null {
  return uniqueViolationTarget(e);
}

async function existingByClientId(clientId: string): Promise<EntryResult | null> {
  const r = await prisma.accessRecord.findUnique({ where: { clientId } });
  if (!r) return null;
  if (r.status === "DENIED") return { status: "denied", recordId: r.id, reasons: ["Acceso negado (registro previo)."] };
  return { status: "ok", recordId: r.id, message: `Entrada ya registrada: ${r.fullNameSnapshot}.`, warnings: [] };
}

/** Avisa al anfitrión (notificación en sistema y correo). Nunca bloquea el registro. */
async function notifyHost(recordId: string) {
  const r = await prisma.accessRecord.findUnique({
    where: { id: recordId },
    include: { hostEmployee: { include: { user: true } }, site: true, entryCheckpoint: true, company: true },
  });
  if (!r?.hostEmployee) return;
  const who = `${r.fullNameSnapshot}${r.companySnapshot ? ` (${r.companySnapshot})` : ""}`;
  const where = `${r.site.name} · ${r.entryCheckpoint.name} a las ${formatSiteTime(r.entryAt, r.site.timezone)}`;
  if (r.hostEmployee.user) {
    await prisma.notification.create({
      data: {
        userId: r.hostEmployee.user.id,
        title: `Llegó tu visita: ${who}`,
        body: `Registró entrada en ${where}. Confirma que la recibes.`,
        link: `/notificaciones?registro=${r.id}`,
      },
    });
  }
  const email = r.hostEmployee.email ?? r.hostEmployee.user?.email;
  if (email && !email.endsWith(".example.mx")) {
    sendMailInBackground({
      to: email,
      subject: `Llegó tu visita: ${who}`,
      text: `Hola ${r.hostEmployee.fullName}:\n\n${who} registró entrada en ${where}.\n\nSCA · Control de Accesos`,
    });
  }
}

// --- Entrada de empleado (2 toques) --------------------------------------------------

export async function registerEmployeeEntry(user: CurrentUser, input: EmployeeEntryInput, opts: SyncOptions = {}): Promise<EntryResult> {
  const prev = await existingByClientId(input.clientId);
  if (prev) return prev;
  const { at, synced } = eventTime(opts);
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "pedestrian.entry.employee", { at: opts.capturedAt });
  const found = await resolveEmployeeCode(input.code, cp.siteId);
  if (found && "error" in found) throw new AccessError(found.error);
  const emp = found ? await prisma.employee.findUnique({ where: { id: found.employeeId }, include: { site: true, accessLevel: true } }) : null;
  if (!emp) throw new AccessError("No se encontró un empleado con ese gafete o número.");

  if (emp.status === "TERMINATED") {
    const rec = await prisma.$transaction(async (tx) => {
      const r = await tx.accessRecord.create({
        data: {
          clientId: input.clientId,
          siteId: cp.siteId,
          personType: "EMPLOYEE",
          employeeId: emp.id,
          fullNameSnapshot: emp.fullName,
          status: "DENIED",
          entryAt: at,
          entrySyncedAt: synced,
          entryCheckpointId: cp.id,
          entryUserId: user.id,
          notes: "Empleado dado de baja",
        },
      });
      await writeAudit({ userId: user.id, action: "ACCESS_DENIED", entityType: "AccessRecord", entityId: r.id, after: { reason: "terminated" } }, tx);
      return r;
    });
    return { status: "denied", recordId: rec.id, reasons: ["El empleado está dado de baja."] };
  }

  const open = await prisma.accessRecord.findFirst({
    where: { employeeId: emp.id, status: { in: [...OPEN_STATUSES] }, deletedAt: null },
    include: { site: true },
  });
  if (open) {
    await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "DUPLICATE_ENTRY",
        severity: "HIGH",
        title: `Entrada duplicada: ${emp.fullName}`,
        details: { employeeNumber: emp.employeeNumber, openRecordId: open.id },
        accessRecordId: open.id,
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type } }, tx);
    });
    throw new AccessError(
      `${emp.fullName} ya tiene una entrada abierta desde ${formatSiteTime(open.entryAt, open.site.timezone)} en ${open.site.name}. Registra primero su salida.`,
    );
  }

  const screening = await screenPerson({ siteId: cp.siteId, personType: "EMPLOYEE", fullName: emp.fullName });
  const decision = decideEntry({ ...screening, expired: [] }, false);
  if (decision.kind !== "allow") {
    throw new AccessError(`No se puede registrar a ${emp.fullName}: ${decision.reasons.join("; ")}. Usa el registro completo con autorización.`);
  }

  try {
    const rec = await prisma.$transaction(async (tx) => {
      const r = await tx.accessRecord.create({
        data: {
          clientId: input.clientId,
          siteId: cp.siteId,
          personType: "EMPLOYEE",
          employeeId: emp.id,
          fullNameSnapshot: emp.fullName,
          companySnapshot: emp.department ?? null,
          accessLevelId: emp.accessLevelId,
          status: "OPEN",
          entryAt: at,
          entrySyncedAt: synced,
          entryCheckpointId: cp.id,
          entryUserId: user.id,
        },
      });
      await writeAudit(
        { userId: user.id, action: "ACCESS_ENTRY", entityType: "AccessRecord", entityId: r.id, after: { personType: "EMPLOYEE", employeeNumber: emp.employeeNumber, checkpoint: cp.code, offline: !!synced } },
        tx,
      );
      return r;
    }, TX_OPTIONS);
    const warnings = emp.siteId !== cp.siteId ? [`Empleado adscrito a ${emp.site.name}.`] : [];
    return { status: "ok", recordId: rec.id, message: `Entrada registrada: ${emp.fullName}`, warnings };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("clientId")) return (await existingByClientId(input.clientId))!;
    if (u) throw new AccessError(`${emp.fullName} ya tiene una entrada abierta.`);
    throw e;
  }
}

// --- Entrada de visitante / contratista / proveedor -----------------------------------

export async function registerExternalEntry(user: CurrentUser, input: ExternalEntryInput, opts: SyncOptions = {}): Promise<EntryResult> {
  const prev = await existingByClientId(input.clientId);
  if (prev) return prev;
  const cp = await resolveCheckpoint(user, input.checkpointId);
  const { at: now, synced } = eventTime(opts);
  // Módulos: tipo de persona, gafetes (si están activos el gafete es obligatorio) y QR de cita
  const guard = { at: opts.capturedAt };
  await assertCheckpointActions(user, cp, [`pedestrian.entry.${input.personType.toLowerCase()}`, ...(input.visitId ? ["visits.qr"] : [])], guard);
  const badgesOn = await enabledAt(user, cp, "badges.assign", guard);
  if (badgesOn && !input.badgeId) throw new AccessError("Selecciona el gafete.");
  if (!badgesOn && input.badgeId) await assertCheckpointActions(user, cp, "badges.assign", guard);
  // Catálogos (C5): solo valores disponibles en esta caseta. Lo capturado sin conexión ya se ofreció así.
  if (!synced) {
    const place = { siteId: cp.siteId, checkpointId: cp.id };
    await assertValueAvailable("tipos-identificacion", input.idTypeId, place);
    await assertValueAvailable("motivos-visita", input.reasonId, place);
  }
  // Campos personalizados (C7): lo capturado sin conexión no exige obligatorios nuevos.
  const custom = await validateCustomFields("ACCESS_RECORD", { siteId: cp.siteId, checkpointId: cp.id }, input.customFields, { appliesTo: input.personType, lenient: !!synced }).catch((e) => {
    throw e instanceof CustomFieldsError ? new AccessError(e.message) : e;
  });

  // Cita pre-registrada
  const visit = input.visitId
    ? await prisma.visit.findFirst({ where: { id: input.visitId, siteId: cp.siteId } })
    : null;
  if (input.visitId) {
    if (!visit) throw new AccessError("La cita no existe o es de otro sitio.");
    if (visit.status !== "SCHEDULED" && !synced) throw new AccessError("La cita ya fue utilizada o cancelada.");
  }
  const useVisit = visit?.status === "SCHEDULED" ? visit : null;

  // Persona recurrente: por id o por identificación
  let person = input.personId
    ? await prisma.person.findFirst({ where: { id: input.personId, deletedAt: null } })
    : await prisma.person.findFirst({
        where: { idTypeId: input.idTypeId, idNumber: { equals: normalizeCode(input.idNumber), mode: "insensitive" }, deletedAt: null },
      });
  if (person?.anonymizedAt) person = null;

  const company = input.companyId ? await prisma.company.findFirst({ where: { id: input.companyId, deletedAt: null } }) : null;
  const companySnapshot = company?.legalName ?? input.companyName?.trim() ?? null;

  const host = await prisma.employee.findFirst({ where: { id: input.hostEmployeeId, deletedAt: null, status: "ACTIVE" } });
  if (!host) throw new AccessError("Selecciona un anfitrión activo.");

  const badge = input.badgeId
    ? await prisma.badge.findFirst({
        where: { id: input.badgeId, siteId: cp.siteId, deletedAt: null },
        include: { accessLevel: true },
      })
    : null;
  if (input.badgeId && !badge) throw new AccessError("El gafete no existe en este sitio.");
  // Sin conexión otra tableta pudo asignar el mismo gafete: la persona ya entró, se registra sin gafete y se avisa
  const badgeConflict = !!badge && badge.status !== "AVAILABLE";
  if (badgeConflict && !synced) throw new AccessError(`El gafete ${badge.folio} no está disponible.`);

  const screening = await screenPerson({
    siteId: cp.siteId,
    personType: input.personType,
    personId: person?.id,
    fullName: input.fullName,
    idNumber: input.idNumber,
    companyId: company?.id,
  });

  let supervisorId: string | null = null;
  if (input.supervisor) supervisorId = await verifySupervisor(input.supervisor, cp.siteId, user.id);
  const decision = decideEntry(screening, !!supervisorId);
  const restrictedHit = screening.restricted.length > 0;
  // Capturado sin conexión: la persona ya está dentro. Se registra y se alerta para localizarla (D-048)
  const offlineOverride = !!synced && decision.kind !== "allow";

  // Necesita supervisor: alerta (una por intento) y se regresa a la caseta
  if (decision.kind === "needs_supervisor" && !offlineOverride) {
    const alert = await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: restrictedHit ? "RESTRICTED_MATCH" : "EXPIRED_DOCUMENT",
        severity: restrictedHit ? "CRITICAL" : "HIGH",
        title: `${restrictedHit ? "Coincidencia con lista restringida" : "Documentos vencidos"}: ${input.fullName}`,
        details: { fullName: input.fullName, idNumber: maskTail(input.idNumber), company: companySnapshot, reasons: decision.reasons },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type, reasons: decision.reasons } }, tx);
      return a;
    });
    return { status: "needs_supervisor", reasons: decision.reasons, alertId: alert.id };
  }

  const settings = await getSettings();
  const personData = {
    fullName: input.fullName.trim(),
    companyId: company?.id ?? null,
    idTypeId: input.idTypeId,
    idNumber: normalizeCode(input.idNumber),
  };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const p = person
        ? await tx.person.update({ where: { id: person.id }, data: { ...personData, type: person.type === input.personType ? undefined : input.personType } })
        : await tx.person.create({ data: { ...personData, type: input.personType } });

      const denied = decision.kind === "deny" && !offlineOverride;
      const useBadge = !!badge && !denied && !badgeConflict;
      const r = await tx.accessRecord.create({
        data: {
          clientId: input.clientId,
          siteId: cp.siteId,
          personType: input.personType,
          personId: p.id,
          fullNameSnapshot: personData.fullName,
          companyId: company?.id,
          companySnapshot,
          idTypeId: input.idTypeId,
          idNumber: personData.idNumber,
          hostEmployeeId: host.id,
          hostConfirmedAt: useVisit ? now : null,
          reasonId: input.reasonId || null,
          reasonText: input.reasonText?.trim() || null,
          authorizedBy: input.authorizedBy.trim(),
          badgeId: useBadge ? badge.id : null,
          accessLevelId: denied ? null : (badge?.accessLevelId ?? null),
          visitId: useVisit?.id,
          status: denied ? "DENIED" : "OPEN",
          entryAt: now,
          entrySyncedAt: synced,
          entryCheckpointId: cp.id,
          entryUserId: user.id,
          privacyAcceptedAt: now,
          privacyNoticeVersion: String(settings["privacy.noticeVersion"]),
          notes: input.notes?.trim() || null,
          customFields: custom.values as Prisma.InputJsonObject,
          customFieldsVersion: custom.version,
          items: denied ? undefined : { create: input.items.map((i) => ({ description: i.description.trim(), serialNumber: i.serialNumber?.trim() || null })) },
        },
      });

      for (const [kind, dataUrl] of [
        ["PERSON_PHOTO", input.personPhoto],
        ["ID_PHOTO", input.idPhoto],
        ["SIGNATURE", input.signature],
      ] as const) {
        await storeEvidence(tx, { kind, entityType: "AccessRecord", entityId: r.id, dataUrl, uploadedById: user.id, siteCode: cp.site.code });
      }

      if (denied) {
        const a = await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "RESTRICTED_MATCH",
          severity: "CRITICAL",
          title: `Acceso negado por lista restringida: ${personData.fullName}`,
          details: { reasons: decision.reasons },
          accessRecordId: r.id,
        });
        await writeAudit({ userId: user.id, action: "ACCESS_DENIED", entityType: "AccessRecord", entityId: r.id, after: { reasons: decision.reasons, alertId: a.id } }, tx);
        return { record: r, denied: true, warnings: [] as string[] };
      }

      if (useBadge) await tx.badge.update({ where: { id: badge.id }, data: { status: "ASSIGNED" } });
      if (useVisit) await tx.visit.update({ where: { id: useVisit.id }, data: { status: "ARRIVED", personId: p.id } });

      const warnings: string[] = [];
      if (offlineOverride) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: restrictedHit ? "RESTRICTED_MATCH" : "EXPIRED_DOCUMENT",
          severity: restrictedHit ? "CRITICAL" : "HIGH",
          title: `Ingreso sin conexión ${restrictedHit ? "con coincidencia en lista restringida" : "con documentos vencidos"}: localizar a ${personData.fullName}`,
          details: { reasons: decision.reasons, capturedAt: now.toISOString(), offline: true },
          accessRecordId: r.id,
        });
        warnings.push(`Se sincronizó con ${restrictedHit ? "coincidencia en lista restringida" : "documentos vencidos"}: se generó alerta para el supervisor.`);
      }
      if (badge && badgeConflict) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "BADGE_NOT_RETURNED",
          severity: "MEDIUM",
          title: `Gafete ${badge.folio} asignado dos veces sin conexión: ${personData.fullName}`,
          details: { badge: badge.folio, offline: true },
          accessRecordId: r.id,
        });
        warnings.push(`El gafete ${badge.folio} ya estaba asignado: se registró sin gafete y se generó alerta.`);
      }

      if (supervisorId) {
        const type = restrictedHit ? "RESTRICTED_OVERRIDE" : "EXPIRED_DOCUMENT_OVERRIDE";
        const auth = await tx.exceptionAuthorization.create({
          data: {
            siteId: cp.siteId,
            type,
            entityType: "AccessRecord",
            entityId: r.id,
            justification: input.supervisor!.justification.trim(),
            requestedById: user.id,
            grantedById: supervisorId,
          },
        });
        if (input.alertId) {
          await tx.alert.updateMany({
            where: { id: input.alertId, siteId: cp.siteId, status: "OPEN" },
            data: { accessRecordId: r.id, status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: supervisorId },
          });
        }
        await writeAudit(
          { userId: supervisorId, action: "EXCEPTION_AUTHORIZED", entityType: "ExceptionAuthorization", entityId: auth.id, after: { type, recordId: r.id, requestedBy: user.id } },
          tx,
        );
      }

      const hours = cp.site.operatingHours as { start: string; end: string } | null;
      if (isOutsideHours(localHHMM(now, cp.site.timezone), hours)) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "OFF_HOURS_ENTRY",
          severity: "MEDIUM",
          title: `Ingreso fuera de horario: ${personData.fullName}`,
          details: { hours },
          accessRecordId: r.id,
        });
        warnings.push("Ingreso fuera del horario permitido: se generó alerta.");
      }
      if (badge?.accessLevel.requiresEscort) warnings.push("Este nivel de acceso requiere escolta.");

      await writeAudit(
        {
          userId: user.id,
          action: "ACCESS_ENTRY",
          entityType: "AccessRecord",
          entityId: r.id,
          after: { personType: input.personType, fullName: personData.fullName, badge: useBadge ? badge.folio : null, checkpoint: cp.code, visitId: useVisit?.id ?? null, supervisorId, offline: !!synced },
        },
        tx,
      );
      return { record: r, denied: false, warnings };
    }, TX_OPTIONS);

    if (result.denied) return { status: "denied", recordId: result.record.id, reasons: decision.kind === "deny" ? decision.reasons : [] };
    await notifyHost(result.record.id).catch((e) => log.error("access.host_notification_failed", { recordId: result.record.id, err: e }));
    return {
      status: "ok",
      recordId: result.record.id,
      message: `Entrada registrada: ${personData.fullName} · ${PERSON_TYPE[input.personType]}${badge && !badgeConflict ? ` · gafete ${badge.folio}` : ""}`,
      warnings: result.warnings,
    };
  } catch (e) {
    const u = uniqueViolation(e);
    if (u?.includes("clientId")) return (await existingByClientId(input.clientId))!;
    if (u?.includes("badge") && badge) throw new AccessError(`El gafete ${badge.folio} acaba de asignarse a otra persona.`);
    if (u?.includes("person")) throw new AccessError(`${input.fullName} ya tiene una entrada abierta. Registra primero su salida.`);
    if (u?.includes("idTypeId")) throw new AccessError("Ya existe otra persona con esa identificación.");
    throw e;
  }
}

// --- Salida -------------------------------------------------------------------------

export interface ExitResult {
  recordId: string;
  message: string;
  warnings: string[];
}

export async function registerExit(user: CurrentUser, input: ExitInput, opts: SyncOptions = {}): Promise<ExitResult> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  if (input.clientId) {
    const done = await prisma.accessRecord.findUnique({ where: { exitClientId: input.clientId } });
    if (done) return { recordId: done.id, message: `La salida de ${done.fullNameSnapshot} ya estaba registrada.`, warnings: [] };
  }
  const rec = await prisma.accessRecord.findFirst({
    where: { id: input.recordId, deletedAt: null },
    include: { badge: true, items: true },
  });
  if (!rec || rec.siteId !== cp.siteId) throw new AccessError("No se encontró el registro en este sitio.");
  if (rec.status === "CLOSED") return { recordId: rec.id, message: `La salida de ${rec.fullNameSnapshot} ya estaba registrada.`, warnings: [] };
  if (rec.status !== "OPEN") throw new AccessError("Este registro no admite salida.");
  if (rec.cargoAccessId) throw new AccessError("La salida de choferes se registra con la salida de la unidad de carga.");
  if (rec.badgeId && input.badgeReturned === null) throw new AccessError("Indica si devolvió el gafete.");
  // Cerrar lo abierto antes de desactivar el módulo sigue permitido (closesOpen); "extraviado" no cierra nada
  const exitKeys = ["pedestrian.exit", ...(rec.badgeId ? [input.badgeReturned ? "badges.return" : "badges.lost"] : [])];
  await assertCheckpointActions(user, cp, exitKeys, { at: opts.capturedAt, openedAt: rec.entryAt });

  const t = eventTime(opts);
  const now = clampExitTime(t.at, rec.entryAt);
  const verified = new Set(input.verifiedItemIds);
  const missingItems = rec.items.filter((i) => !verified.has(i.id));
  const warnings: string[] = [];

  await prisma.$transaction(async (tx) => {
    const upd = await tx.accessRecord.updateMany({
      where: { id: rec.id, status: "OPEN" },
      data: {
        status: "CLOSED",
        exitAt: now,
        exitSyncedAt: t.synced,
        exitClientId: input.clientId ?? null,
        exitCheckpointId: cp.id,
        exitUserId: user.id,
        badgeReturned: rec.badgeId ? input.badgeReturned : null,
        exitNotes: input.exitNotes?.trim() || null,
      },
    });
    if (upd.count === 0) return; // otra caseta registró la salida al mismo tiempo
    for (const item of rec.items) {
      await tx.declaredItem.update({ where: { id: item.id }, data: { verifiedAtExit: verified.has(item.id) } });
    }
    if (rec.badge) {
      const returned = input.badgeReturned === true;
      await tx.badge.update({ where: { id: rec.badge.id }, data: { status: returned ? "AVAILABLE" : "LOST" } });
      if (!returned) {
        await createAlert(tx, {
          siteId: cp.siteId,
          checkpointId: cp.id,
          type: "BADGE_NOT_RETURNED",
          severity: "MEDIUM",
          title: `Gafete ${rec.badge.folio} no devuelto: ${rec.fullNameSnapshot}`,
          accessRecordId: rec.id,
        });
        warnings.push(`Gafete ${rec.badge.folio} marcado como extraviado; se generó alerta.`);
      }
    }
    if (missingItems.length) warnings.push(`Pertenencias no verificadas: ${missingItems.map((i) => i.description).join(", ")}.`);
    if (rec.visitId) await tx.visit.update({ where: { id: rec.visitId }, data: { status: "COMPLETED" } });
    await writeAudit(
      {
        userId: user.id,
        action: "ACCESS_EXIT",
        entityType: "AccessRecord",
        entityId: rec.id,
        before: { status: "OPEN" },
        after: { status: "CLOSED", checkpoint: cp.code, badgeReturned: input.badgeReturned, missingItems: missingItems.map((i) => i.description), offline: !!t.synced },
      },
      tx,
    );
  }, TX_OPTIONS);

  return { recordId: rec.id, message: `Salida registrada: ${rec.fullNameSnapshot}`, warnings };
}

/** Salida rápida de empleado por gafete o número. */
export async function registerEmployeeExit(user: CurrentUser, checkpointId: string, code: string, opts: SyncOptions & { clientId?: string } = {}): Promise<ExitResult> {
  const cp = await resolveCheckpoint(user, checkpointId);
  if (opts.clientId) {
    const done = await prisma.accessRecord.findUnique({ where: { exitClientId: opts.clientId } });
    if (done) return { recordId: done.id, message: `La salida de ${done.fullNameSnapshot} ya estaba registrada.`, warnings: [] };
  }
  const found = await resolveEmployeeCode(code, cp.siteId);
  if (found && "error" in found) throw new AccessError(found.error);
  const emp = found ? await prisma.employee.findUnique({ where: { id: found.employeeId } }) : null;
  if (!emp) throw new AccessError("No se encontró un empleado con ese gafete o número.");
  const open = await prisma.accessRecord.findFirst({
    where: { employeeId: emp.id, siteId: cp.siteId, status: "OPEN", deletedAt: null },
  });
  await assertCheckpointActions(user, cp, "pedestrian.exit", { at: opts.capturedAt, openedAt: open?.entryAt });
  if (!open) {
    await prisma.$transaction(async (tx) => {
      const a = await createAlert(tx, {
        siteId: cp.siteId,
        checkpointId: cp.id,
        type: "EXIT_WITHOUT_ENTRY",
        severity: "HIGH",
        title: `Salida sin entrada registrada: ${emp.fullName}`,
        details: { employeeNumber: emp.employeeNumber },
      });
      await writeAudit({ userId: user.id, action: "ALERT_CREATED", entityType: "Alert", entityId: a.id, after: { type: a.type } }, tx);
    });
    throw new AccessError(`${emp.fullName} no tiene entrada abierta en este sitio. Se generó una alerta para el supervisor.`);
  }
  return registerExit(user, { checkpointId, recordId: open.id, badgeReturned: null, verifiedItemIds: [], exitNotes: null, clientId: opts.clientId }, opts);
}

// --- Confirmación del anfitrión ---------------------------------------------------------

export async function confirmHostArrival(user: CurrentUser, recordId: string): Promise<void> {
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { employeeId: true } });
  const rec = await prisma.accessRecord.findUnique({ where: { id: recordId } });
  if (!rec || !me?.employeeId || rec.hostEmployeeId !== me.employeeId) throw new AccessError("Esta visita no es tuya.");
  if (rec.hostConfirmedAt) return;
  await prisma.$transaction(async (tx) => {
    await tx.accessRecord.update({ where: { id: rec.id }, data: { hostConfirmedAt: new Date() } });
    await writeAudit({ userId: user.id, action: "HOST_CONFIRMED", entityType: "AccessRecord", entityId: rec.id }, tx);
  });
}

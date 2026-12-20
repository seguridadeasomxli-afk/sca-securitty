/**
 * Seed de desarrollo / demo: 4 sitios, 2–3 casetas por sitio, catálogos completos y
 * 90 días de operación realista (personas, vehículos, carga, sellos, inspecciones,
 * patio y alertas). Determinístico con SEED_RANDOM. NO ejecutar en producción.
 *
 *   npm run db:seed
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { computeAuditHash } from "../../src/lib/audit-core";
import { hashPassword } from "../../src/lib/auth/password";
import { mfaRequiredForRole } from "../../src/lib/auth/mfa-policy";
import { encrypt } from "../../src/lib/crypto";
import { DEMO_GUARD_PIN, DEMO_PASSWORD, DEMO_TOTP_SECRET } from "./demo-credentials";
import { hashPin } from "../../src/lib/auth/pin";
import { encryptExistingFields } from "../../src/lib/security/field-migration";
import { maskTail } from "../../src/lib/mask";
import { PERMISSIONS } from "../../src/lib/rbac/permissions";
import { DEFAULT_ROLES } from "../../src/lib/rbac/roles";
import { localToUtc, siteHourAndWeekday, siteYmd } from "../../src/lib/time";
import { computeNextRun } from "../../src/lib/analytics/schedule";
import { containerCheckDigit } from "../../src/lib/validation/identifiers";
import {
  CAR_MAKES,
  CHECKPOINTS,
  COLORS,
  COMPANIES,
  CONTAINER_OWNERS,
  DECLARED_ITEMS,
  DEPARTMENTS,
  FIRST_NAMES_F,
  FIRST_NAMES_M,
  ID_TYPES,
  INSPECTION_POINTS,
  PLATE_STATES,
  SHIFTS,
  SITES,
  SURNAMES,
  TRUCK_MAKES,
  VISIT_REASONS,
  ZONES,
} from "./data";
import { Rng } from "./random";
import { pgAdapter } from "../../src/lib/prisma-adapter";
import { syncModules, syncSystemCatalogs, syncSystemTemplates } from "../../src/lib/modules/sync";

const prisma = new PrismaClient({ adapter: pgAdapter() });
const rng = new Rng(Number(process.env.SEED_RANDOM ?? 20260101));
const DAYS = 90;
const NOW = new Date();
const NOW_MS = NOW.getTime();
const MIN = 60_000;

type PersonType = "EMPLOYEE" | "VISITOR" | "CONTRACTOR" | "SUPPLIER" | "DRIVER";

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function fullName(): { name: string; female: boolean } {
  const female = rng.chance(0.42);
  const first = rng.pick(female ? FIRST_NAMES_F : FIRST_NAMES_M);
  const second = rng.chance(0.3) ? ` ${rng.pick(female ? FIRST_NAMES_F : FIRST_NAMES_M)}` : "";
  return { name: `${first}${second} ${rng.pick(SURNAMES)} ${rng.pick(SURNAMES)}`, female };
}

const usedPlates = new Set<string>();
function plate(kind: "car" | "truck" | "trailer"): string {
  for (;;) {
    const p =
      kind === "car"
        ? `${rng.letters(3)}${rng.digits(3)}${rng.letters(1)}`
        : kind === "truck"
          ? `${rng.digits(2)}${rng.letters(2)}${rng.digits(1)}${rng.letters(1)}`
          : `${rng.digits(2)}${rng.letters(2)}${rng.digits(3)}`;
    if (!usedPlates.has(p)) {
      usedPlates.add(p);
      return p;
    }
  }
}

const usedRfc = new Set<string>();
function rfc(name: string): string {
  const letters = name
    .normalize("NFD")
    .replace(/[^A-Za-z ]/g, "")
    .toUpperCase()
    .split(" ")
    .filter((w) => w.length > 2 && !["DEL", "LAS", "LOS", "SAS"].includes(w))
    .map((w) => w[0])
    .join("")
    .padEnd(3, "X")
    .slice(0, 3);
  for (;;) {
    const yy = rng.int(90, 99).toString().slice(-2);
    const mm = String(rng.int(1, 12)).padStart(2, "0");
    const dd = String(rng.int(1, 28)).padStart(2, "0");
    const r = `${letters}${yy}${mm}${dd}${rng.letters(2)}${rng.digits(1)}`;
    if (!usedRfc.has(r)) {
      usedRfc.add(r);
      return r;
    }
  }
}

function containerNumber(): string {
  const prefix = `${rng.pick(CONTAINER_OWNERS)}U${rng.digits(6)}`;
  return `${prefix}${containerCheckDigit(prefix)}`;
}

/** Día local (YYYY-MM-DD) desplazado `offset` días respecto a hoy en la zona del sitio. */
function ymdOffset(tz: string, offset: number): string {
  const [y, m, d] = siteYmd(NOW, tz).split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/**
 * Instante UTC de una hora "de pared" del sitio. Se construye con la hora local
 * (no sumando minutos a la medianoche) para respetar los días de cambio de horario.
 */
function at(ymd: string, minutesFromMidnight: number, tz: string): Date {
  const total = Math.round(minutesFromMidnight);
  const dayShift = Math.floor(total / 1440);
  const m = total - dayShift * 1440;
  const [y, mo, d] = ymd.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, mo - 1, d + dayShift)).toISOString().slice(0, 10);
  return localToUtc(day, `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, tz);
}

/** Teléfono de 10 dígitos con lada */
const phone = (area: string) => `${area}${rng.digits(10 - area.length)}`;
const dateOnly = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T12:00:00.000Z`);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Disponibilidad de recursos compartidos entre sitios (gafetes, tractos, choferes,
 * remolques, vehículos) por intervalos [inicio, fin): evita que un recurso esté
 * en dos lugares a la vez sin importar el orden de generación.
 */
class BusyTracker {
  private intervals = new Map<string, [number, number][]>();
  isFree(id: string, from: number, to: number) {
    return !(this.intervals.get(id) ?? []).some(([a, b]) => a < to && from < b);
  }
  take(id: string, from: number, to: number) {
    const list = this.intervals.get(id) ?? [];
    list.push([from, to]);
    this.intervals.set(id, list);
  }
  /** Ajusta el fin del intervalo que inicia en `from` (o lo elimina si newEnd <= from). */
  setEnd(id: string, from: number, newEnd: number) {
    const list = this.intervals.get(id) ?? [];
    const i = list.findIndex(([a]) => a === from);
    if (i < 0) return;
    if (newEnd <= from) list.splice(i, 1);
    else list[i] = [from, newEnd];
  }
  /** Cierra el intervalo abierto (fin infinito) del recurso. */
  closeOpen(id: string, end: number) {
    const list = this.intervals.get(id) ?? [];
    const i = list.findIndex(([, b]) => b === Number.POSITIVE_INFINITY);
    if (i >= 0) list[i] = [list[i]![0], end];
  }
  /** Primer recurso libre de una lista (empezando en posición aleatoria). */
  acquire(ids: readonly string[], from: number, to: number): string | null {
    const start = rng.int(0, Math.max(ids.length - 1, 0));
    for (let i = 0; i < ids.length; i++) {
      const id = ids[(start + i) % ids.length]!;
      if (this.isFree(id, from, to)) {
        this.take(id, from, to);
        return id;
      }
    }
    return null;
  }
}

async function insertMany<T>(label: string, rows: T[], fn: (chunk: T[]) => Promise<unknown>, size = 2000) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
  console.log(`  · ${label}: ${rows.length.toLocaleString("es-MX")}`);
}

// ---------------------------------------------------------------------------
// Limpieza
// ---------------------------------------------------------------------------

async function truncateAll() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  // Los triggers de integridad (SEC-003) impiden TRUNCATE. El seed corre como DUEÑO del esquema
  // (scripts/db-owner.mjs), único rol que puede suspenderlos; el rol de la app (sca_app) no puede.
  const guarded = ["audit_logs", "access_records", "seals", "config_changes", "pension_seals"];
  for (const t of guarded) await prisma.$executeRawUnsafe(`ALTER TABLE "public"."${t}" DISABLE TRIGGER USER`);
  try {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  } finally {
    for (const t of guarded) await prisma.$executeRawUnsafe(`ALTER TABLE "public"."${t}" ENABLE TRIGGER USER`);
  }
}

// ---------------------------------------------------------------------------
// Principal
// ---------------------------------------------------------------------------

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.SEED_FORCE !== "1") {
    throw new Error("El seed de demo no se ejecuta en producción (usa SEED_FORCE=1 solo en ambientes de prueba).");
  }
  const t0 = Date.now();
  console.log("Limpiando base de datos…");
  await truncateAll();

  // ---------------- Organización, roles y permisos ----------------
  console.log("Organización, roles y permisos…");
  await prisma.organization.create({ data: { id: "org_default", name: "Organización Demo de Logística" } });
  // Registro de módulos (D-057). Sin filas de configuración todo queda activo como antes.
  await syncModules(prisma);
  await syncSystemTemplates(prisma);
  await syncSystemCatalogs(prisma);
  await prisma.configVersion.create({ data: { id: 1, version: 0 } });
  await prisma.permission.createMany({
    data: Object.entries(PERMISSIONS).map(([key, p]) => ({ id: `perm_${key}`, key, group: p.group, description: p.description })),
  });
  const roleIds: Record<string, string> = {};
  for (const r of DEFAULT_ROLES) {
    roleIds[r.key] = `role_${r.key.toLowerCase()}`;
    await prisma.role.create({
      data: {
        id: roleIds[r.key],
        key: r.key,
        name: r.name,
        description: r.description,
        system: true,
        idleTimeoutMinutes: r.idleTimeoutMinutes,
        permissions: { create: r.permissions.map((k) => ({ permissionId: `perm_${k}` })) },
      },
    });
  }

  // ---------------- Catálogos simples ----------------
  console.log("Catálogos…");
  await prisma.identificationType.createMany({ data: ID_TYPES.map(([code, name], i) => ({ id: `idt_${code}`, code, name, sortOrder: (i + 1) * 10 })) });
  await prisma.visitReason.createMany({ data: VISIT_REASONS.map((name, i) => ({ id: `vr_${i}`, name, sortOrder: (i + 1) * 10 })) });
  const movement = { LOAD: "mt_load", UNLOAD: "mt_unload", EMPTY: "mt_empty", TRAILER_SWAP: "mt_swap", YARD_MOVE: "mt_yard" } as const;
  await prisma.movementType.createMany({
    data: [
      { id: movement.LOAD, code: "LOAD", name: "Carga", behavior: "LOAD", sortOrder: 10 },
      { id: movement.UNLOAD, code: "UNLOAD", name: "Descarga", behavior: "UNLOAD", sortOrder: 20 },
      { id: movement.EMPTY, code: "EMPTY", name: "Vacío", behavior: "EMPTY", sortOrder: 30 },
      { id: movement.TRAILER_SWAP, code: "TRAILER_SWAP", name: "Cambio de remolque", behavior: "TRAILER_SWAP", sortOrder: 40 },
      { id: movement.YARD_MOVE, code: "YARD_MOVE", name: "Maniobra en patio", behavior: "YARD_MOVE", sortOrder: 50 },
    ],
  });
  const op = { EXPORT: "ot_export", DOMESTIC: "ot_domestic" } as const;
  await prisma.operationType.createMany({
    data: [
      { id: op.EXPORT, code: "EXPORT", name: "Exportación" },
      { id: op.DOMESTIC, code: "DOMESTIC", name: "Nacional" },
      { id: "ot_import", code: "IMPORT", name: "Importación", active: false },
      { id: "ot_transit", code: "TRANSIT", name: "Tránsito", active: false },
    ],
  });
  const level = {
    OFFICE: "al_office",
    OPS: "al_ops",
    MAINT: "al_maint",
    ESCORT: "al_escort",
    FULL: "al_full",
    CARRIER: "al_carrier",
  } as const;
  await prisma.accessLevel.createMany({
    data: [
      { id: level.OFFICE, name: "General oficinas", badgeColor: "#2563eb", allowedZoneTypes: ["OFFICES"], description: "Personal administrativo y visitantes de oficinas." },
      { id: level.OPS, name: "Operaciones patio y andenes", badgeColor: "#16a34a", allowedZoneTypes: ["PATIO", "DOCKS", "WAREHOUSE"] },
      { id: level.MAINT, name: "Mantenimiento", badgeColor: "#f59e0b", allowedZoneTypes: ["WORKSHOP", "PATIO", "WAREHOUSE", "DOCKS"] },
      { id: level.ESCORT, name: "Visitante con escolta", badgeColor: "#dc2626", allowedZoneTypes: ["OFFICES"], requiresEscort: true },
      { id: level.FULL, name: "Acceso total", badgeColor: "#7c3aed", allowedZoneTypes: ["PATIO", "DOCKS", "OFFICES", "WAREHOUSE", "WORKSHOP", "RESTRICTED", "OTHER"] },
      { id: level.CARRIER, name: "Transportista", badgeColor: "#0891b2", allowedZoneTypes: ["PATIO", "DOCKS"] },
    ],
  });

  // Límites de sobreestancia globales (minutos)
  await prisma.overstayRule.createMany({
    data: [
      { personType: "VISITOR", warnMinutes: 180, limitMinutes: 240 },
      { personType: "SUPPLIER", warnMinutes: 120, limitMinutes: 180 },
      { personType: "CONTRACTOR", warnMinutes: 600, limitMinutes: 720 },
      { personType: "DRIVER", warnMinutes: 240, limitMinutes: 360 },
      { personType: "EMPLOYEE", warnMinutes: 660, limitMinutes: 840 },
      { vehicleCategory: "TRACTOR", warnMinutes: 300, limitMinutes: 480 },
      { vehicleCategory: "VISITOR", warnMinutes: 180, limitMinutes: 240 },
      { vehicleCategory: "SUPPLIER", warnMinutes: 120, limitMinutes: 180 },
      { vehicleCategory: "CONTRACTOR", warnMinutes: 600, limitMinutes: 720 },
    ].map((r, i) => ({ id: `osr_${i}`, ...r }) as Prisma.OverstayRuleCreateManyInput),
  });
  const LIMITS: Record<string, number> = { VISITOR: 240, SUPPLIER: 180, CONTRACTOR: 720, DRIVER: 360, EMPLOYEE: 840 };

  await prisma.systemSetting.createMany({
    data: [
      { key: "retention.visitorIdPhotoDays", value: 90 },
      { key: "retention.visitorPhotoDays", value: 365 },
      { key: "retention.accessRecordYears", value: 5 },
      { key: "privacy.noticeVersion", value: "2026-01" },
    ],
  });

  // ---------------- Sitios, zonas, andenes, casetas, turnos ----------------
  console.log("Sitios y casetas…");
  type SiteCtx = {
    id: string;
    code: string;
    name: string;
    tz: string;
    border: boolean;
    checkpoints: { id: string; code: string; direction: string; modality: string }[];
    docks: string[];
    shiftIds: string[];
    pedestrianCp: string;
    vehicleCp: string;
    cargoInCp: string;
    cargoOutCp: string;
  };
  const sites: SiteCtx[] = [];
  for (const s of SITES) {
    const siteId = `site_${s.code.toLowerCase()}`;
    await prisma.site.create({
      data: {
        id: siteId,
        organizationId: "org_default",
        code: s.code,
        name: s.name,
        timezone: s.timezone,
        address: s.address,
        operatingHours: { start: "05:00", end: "23:30" },
      },
    });
    const zoneIds: Record<string, string> = {};
    for (const [name, type] of ZONES) {
      const id = rng.id("zone");
      zoneIds[type] = id;
      await prisma.zone.create({ data: { id, siteId, name, type } });
    }
    const dockCount = s.code === "CUA" ? 12 : s.code === "ENS" ? 6 : 10;
    const docks: string[] = [];
    for (let i = 1; i <= dockCount; i++) {
      const id = rng.id("dock");
      docks.push(id);
      await prisma.dock.create({ data: { id, siteId, zoneId: zoneIds.DOCKS, code: `A${String(i).padStart(2, "0")}`, name: `Andén ${i}` } });
    }
    const cps: SiteCtx["checkpoints"] = [];
    for (const c of CHECKPOINTS[s.code]!) {
      const id = `cp_${s.code.toLowerCase()}_${c.code.toLowerCase()}`;
      cps.push({ id, code: c.code, direction: c.direction, modality: c.modality });
      await prisma.checkpoint.create({ data: { id, siteId, code: c.code, name: c.name, direction: c.direction, modality: c.modality } });
      await prisma.device.create({
        data: { checkpointId: id, type: "TABLET", name: `Tablet ${s.code}-${c.code}`, identifier: `TAB-${s.code}-${c.code}-${rng.hex(6).toUpperCase()}` },
      });
      if (c.modality === "HEAVY_CARGO" || c.modality === "MIXED") {
        await prisma.device.create({
          data: { checkpointId: id, type: "CAMERA", name: `Cámara LPR ${s.code}-${c.code}`, identifier: `CAM-${s.code}-${c.code}-${rng.hex(6).toUpperCase()}` },
        });
      }
    }
    const shiftIds: string[] = [];
    for (const sh of SHIFTS) {
      const id = rng.id("shift");
      shiftIds.push(id);
      await prisma.shift.create({ data: { id, siteId, name: sh.name, startTime: sh.start, endTime: sh.end } });
    }
    const find = (pred: (c: SiteCtx["checkpoints"][number]) => boolean) => cps.find(pred)?.id;
    const pedestrianCp = find((c) => c.modality === "PEDESTRIAN") ?? find((c) => c.modality === "MIXED")!;
    const vehicleCp = find((c) => c.modality === "LIGHT_VEHICLE") ?? find((c) => c.modality === "MIXED")!;
    const cargoInCp = find((c) => c.modality === "HEAVY_CARGO" && c.direction !== "EXIT")!;
    const cargoOutCp = find((c) => c.modality === "HEAVY_CARGO" && c.direction === "EXIT") ?? cargoInCp;
    sites.push({ id: siteId, code: s.code, name: s.name, tz: s.timezone, border: s.border, checkpoints: cps, docks, shiftIds, pedestrianCp, vehicleCp, cargoInCp, cargoOutCp });
  }

  // ---------------- Empresas y documentos ----------------
  console.log("Empresas, personas y vehículos…");
  const companies = COMPANIES.map((c) => ({ id: rng.id("co"), legalName: c.name, tradeName: c.trade, type: c.type, rfc: rfc(c.name) }));
  await prisma.company.createMany({
    data: companies.map((c) => ({
      ...c,
      phone: phone(rng.pick(["686", "664", "646", "55"])),
      email: `contacto@${c.tradeName.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}.example.mx`,
    })),
  });
  const byType = (t: string) => companies.filter((c) => c.type === t);
  const carriers = byType("CARRIER");
  const suppliers = byType("SUPPLIER");
  const contractors = byType("CONTRACTOR");
  const clients = byType("CLIENT");
  const corporate = byType("CORPORATE_VISITOR");

  const documents: Prisma.DocumentCreateManyInput[] = [];
  const expiryFromNow = (minDays: number, maxDays: number) => dateOnly(new Date(NOW_MS + rng.int(minDays, maxDays) * 86_400_000));
  for (const c of contractors) {
    for (const type of ["CONTRACT", "REPSE", "IMSS", "INSURANCE_POLICY"] as const) {
      const expired = rng.chance(0.08);
      const soon = !expired && rng.chance(0.12);
      documents.push({
        companyId: c.id,
        type,
        number: `${type.slice(0, 3)}-${rng.digits(6)}`,
        issuedAt: expiryFromNow(-400, -200),
        expiresAt: expired ? expiryFromNow(-40, -1) : soon ? expiryFromNow(1, 28) : expiryFromNow(60, 420),
      });
    }
  }
  for (const c of [...carriers, ...suppliers]) {
    documents.push({
      companyId: c.id,
      type: "INSURANCE_POLICY",
      number: `POL-${rng.digits(8)}`,
      issuedAt: expiryFromNow(-300, -100),
      expiresAt: rng.chance(0.07) ? expiryFromNow(-30, -1) : rng.chance(0.1) ? expiryFromNow(1, 25) : expiryFromNow(40, 380),
    });
    if (c.type === "CARRIER") documents.push({ companyId: c.id, type: "CONTRACT", number: `CTR-${rng.digits(5)}`, issuedAt: expiryFromNow(-500, -300), expiresAt: expiryFromNow(30, 700) });
  }

  // ---------------- Empleados ----------------
  type Emp = { id: string; siteId: string; name: string; dept: (typeof DEPARTMENTS)[number]; shift: number | "office"; accessLevelId: string; hasCar: boolean };
  const employees: Emp[] = [];
  const employeeRows: Prisma.EmployeeCreateManyInput[] = [];
  for (const s of sites) {
    const count = s.code === "CUA" ? 110 : s.code === "ENS" ? 60 : 90;
    for (let i = 1; i <= count; i++) {
      const dept = rng.weighted(DEPARTMENTS.map((d) => [d, d.weight] as const));
      const { name } = fullName();
      const id = rng.id("emp");
      const number = `${s.code}-${String(i).padStart(4, "0")}`;
      const accessLevelId =
        dept.name === "Dirección" || dept.name === "Seguridad Patrimonial" || dept.name === "Sistemas"
          ? level.FULL
          : dept.name === "Mantenimiento"
            ? level.MAINT
            : dept.office
              ? level.OFFICE
              : level.OPS;
      const shift: Emp["shift"] = dept.office ? "office" : rng.weighted([[0, 50], [1, 35], [2, 15]] as const);
      const terminated = rng.chance(0.03);
      employeeRows.push({
        id,
        employeeNumber: number,
        fullName: name,
        position: rng.pick(dept.positions),
        department: dept.name,
        siteId: s.id,
        badgeCode: `EMP-${number}-${rng.hex(6).toUpperCase()}`,
        accessLevelId,
        email: `${number.toLowerCase()}@demo-logistica.example.mx`,
        phone: phone(s.code === "CUA" ? "55" : "686"),
        status: terminated ? "TERMINATED" : "ACTIVE",
      });
      if (!terminated) employees.push({ id, siteId: s.id, name, dept, shift, accessLevelId, hasCar: rng.chance(0.3) });
    }
  }
  await insertMany("empleados", employeeRows, (c) => prisma.employee.createMany({ data: c }));

  // ---------------- Personas externas ----------------
  type Ext = { id: string; type: PersonType; name: string; companyId: string | null; companyName: string | null; idTypeId: string; idNumber: string; licenseExpired?: boolean; licenseNumber?: string; licenseExpiresAt?: Date };
  const persons: Ext[] = [];
  const personRows: Prisma.PersonCreateManyInput[] = [];
  const driverRows: Prisma.DriverProfileCreateManyInput[] = [];
  const addPerson = (type: PersonType, company: (typeof companies)[number] | null) => {
    const { name } = fullName();
    const id = rng.id("per");
    const idTypeId = type === "DRIVER" ? "idt_LIC_FEDERAL" : rng.weighted([["idt_INE", 80], ["idt_PASAPORTE", 10], ["idt_LICENCIA", 10]] as const);
    const idNumber = idTypeId === "idt_INE" ? `${rng.letters(6)}${rng.digits(8)}H${rng.digits(3)}` : idTypeId === "idt_PASAPORTE" ? `G${rng.digits(8)}` : `${rng.letters(1)}${rng.digits(9)}`;
    const p: Ext = { id, type, name, companyId: company?.id ?? null, companyName: company?.tradeName ?? null, idTypeId, idNumber };
    personRows.push({
      id,
      type,
      fullName: name,
      companyId: p.companyId,
      idTypeId,
      idNumber,
      phone: phone(rng.pick(["686", "664", "646", "55", "33"])),
      accessValidFrom: type === "CONTRACTOR" ? expiryFromNow(-200, -100) : null,
      accessValidUntil: type === "CONTRACTOR" ? (rng.chance(0.06) ? expiryFromNow(-20, -1) : expiryFromNow(20, 300)) : null,
    });
    if (type === "DRIVER") {
      const expired = rng.chance(0.05);
      p.licenseExpired = expired;
      p.licenseNumber = `${rng.letters(3)}${rng.digits(7)}`;
      p.licenseExpiresAt = expired ? expiryFromNow(-60, -1) : rng.chance(0.08) ? expiryFromNow(1, 28) : expiryFromNow(40, 900);
      driverRows.push({ personId: id, licenseNumber: p.licenseNumber, licenseType: rng.pick(["B", "C", "E", "E"]), licenseExpiresAt: p.licenseExpiresAt });
    }
    persons.push(p);
    return p;
  };
  for (let i = 0; i < 260; i++) addPerson("VISITOR", rng.chance(0.6) ? rng.pick([...corporate, ...clients]) : null);
  for (let i = 0; i < 90; i++) addPerson("CONTRACTOR", rng.pick(contractors));
  for (let i = 0; i < 70; i++) addPerson("SUPPLIER", rng.pick(suppliers));
  for (let i = 0; i < 190; i++) addPerson("DRIVER", carriers[i % carriers.length]!);
  await insertMany("personas externas", personRows, (c) => prisma.person.createMany({ data: c }));
  await insertMany("licencias federales", driverRows, (c) => prisma.driverProfile.createMany({ data: c }));
  for (const p of persons.filter((x) => x.type === "CONTRACTOR")) {
    if (rng.chance(0.7)) documents.push({ personId: p.id, type: "DC3", number: `DC3-${rng.digits(6)}`, issuedAt: expiryFromNow(-300, -30), expiresAt: rng.chance(0.07) ? expiryFromNow(-30, -1) : expiryFromNow(15, 500) });
    documents.push({ personId: p.id, type: "SUA", number: `SUA-${rng.digits(7)}`, issuedAt: expiryFromNow(-40, -5), expiresAt: rng.chance(0.08) ? expiryFromNow(-10, -1) : expiryFromNow(5, 40) });
  }
  await insertMany("documentos", documents, (c) => prisma.document.createMany({ data: c }));

  const visitors = persons.filter((p) => p.type === "VISITOR");
  const contractorPeople = persons.filter((p) => p.type === "CONTRACTOR");
  const supplierPeople = persons.filter((p) => p.type === "SUPPLIER");
  const drivers = persons.filter((p) => p.type === "DRIVER");
  const driversByCarrier = new Map(carriers.map((c) => [c.id, drivers.filter((d) => d.companyId === c.id && !d.licenseExpired)]));
  const expiredDrivers = drivers.filter((d) => d.licenseExpired);

  // ---------------- Vehículos y remolques ----------------
  type Veh = { id: string; plate: string; economic: string | null; make: string; model: string; color: string; category: string; companyId: string | null; ownerPersonId?: string; ownerEmployeeId?: string; siteId?: string };
  const vehicles: Veh[] = [];
  const vehicleRows: Prisma.VehicleCreateManyInput[] = [];
  const addVehicle = (v: Omit<Veh, "id" | "plate" | "make" | "model" | "color"> & { truck?: boolean; assignedArea?: string; responsibleEmployeeId?: string }) => {
    const [make, models] = rng.pick(v.truck ? TRUCK_MAKES : CAR_MAKES);
    const veh: Veh = { ...v, id: rng.id("veh"), plate: plate(v.truck ? "truck" : "car"), make, model: rng.pick(models), color: rng.pick(COLORS) };
    vehicles.push(veh);
    vehicleRows.push({
      id: veh.id,
      category: v.category as Prisma.VehicleCreateManyInput["category"],
      plate: veh.plate,
      plateState: v.truck ? "Federal (SCT)" : rng.pick(PLATE_STATES),
      economicNumber: v.economic,
      make,
      model: veh.model,
      year: rng.int(v.truck ? 2014 : 2010, 2026),
      color: veh.color,
      vehicleType: v.truck ? "Tracto" : rng.pick(["Sedán", "Pickup", "SUV", "Hatchback", "Van"]),
      companyId: v.companyId,
      ownerPersonId: v.ownerPersonId,
      ownerEmployeeId: v.ownerEmployeeId,
      assignedArea: v.assignedArea,
      responsibleEmployeeId: v.responsibleEmployeeId,
    });
    return veh;
  };
  const tractorsByCarrier = new Map<string, Veh[]>();
  for (const c of carriers) {
    const list: Veh[] = [];
    const n = rng.int(8, 13);
    for (let i = 0; i < n; i++) list.push(addVehicle({ category: "TRACTOR", companyId: c.id, economic: `${c.tradeName.slice(0, 2).toUpperCase()}-${rng.digits(3)}`, truck: true }));
    tractorsByCarrier.set(c.id, list);
  }
  const empCar = new Map<string, Veh>();
  for (const e of employees.filter((x) => x.hasCar)) empCar.set(e.id, addVehicle({ category: "EMPLOYEE", companyId: null, economic: null, ownerEmployeeId: e.id }));
  const visitorCar = new Map<string, Veh>();
  for (const v of visitors) if (rng.chance(0.35)) visitorCar.set(v.id, addVehicle({ category: "VISITOR", companyId: v.companyId, economic: null, ownerPersonId: v.id }));
  const companyCars = new Map<string, Veh[]>();
  for (const c of [...suppliers, ...contractors]) {
    const list: Veh[] = [];
    for (let i = 0; i < rng.int(2, 4); i++) list.push(addVehicle({ category: c.type === "SUPPLIER" ? "SUPPLIER" : "CONTRACTOR", companyId: c.id, economic: null }));
    companyCars.set(c.id, list);
  }
  const utilitiesBySite = new Map<string, Veh[]>();
  for (const s of sites) {
    const siteEmps = employees.filter((e) => e.siteId === s.id);
    const list: Veh[] = [];
    for (let i = 1; i <= 6; i++) {
      const resp = rng.pick(siteEmps);
      list.push(
        addVehicle({
          category: i <= 3 ? "COMPANY_UTILITY" : "COMPANY_PICKUP",
          companyId: null,
          economic: `U-${s.code}-${String(i).padStart(2, "0")}`,
          assignedArea: rng.pick(["Mantenimiento", "Logística", "Seguridad Patrimonial", "Compras", "Dirección"]),
          responsibleEmployeeId: resp.id,
          siteId: s.id,
        }),
      );
    }
    utilitiesBySite.set(s.id, list);
  }
  await insertMany("vehículos", vehicleRows, (c) => prisma.vehicle.createMany({ data: c }));

  type Trl = { id: string; economic: string; plate: string | null; container: string | null; companyId: string };
  const trailers: Trl[] = [];
  const trailerRows: Prisma.TrailerCreateManyInput[] = [];
  const usedEconomic = new Set<string>();
  for (let i = 0; i < 340; i++) {
    const owner = rng.chance(0.85) ? rng.pick(carriers) : rng.pick(clients);
    const type = rng.weighted([["DRY_VAN", 55], ["REEFER", 15], ["FLATBED", 8], ["CONTAINER_40", 12], ["CONTAINER_53", 6], ["CONTAINER_20", 4]] as const);
    let economic: string;
    do economic = `${owner.tradeName.slice(0, 2).toUpperCase()}${rng.digits(4)}`;
    while (usedEconomic.has(`${owner.id}:${economic}`));
    usedEconomic.add(`${owner.id}:${economic}`);
    const container = type.startsWith("CONTAINER") ? containerNumber() : null;
    const t: Trl = { id: rng.id("trl"), economic, plate: container ? null : plate("trailer"), container, companyId: owner.id };
    trailers.push(t);
    trailerRows.push({ id: t.id, economicNumber: economic, plate: t.plate, plateState: t.plate ? "Federal (SCT)" : null, type, containerNumber: container, companyId: owner.id });
  }
  await insertMany("remolques y contenedores", trailerRows, (c) => prisma.trailer.createMany({ data: c }));

  // ---------------- Gafetes ----------------
  const badgesBySite = new Map<string, Record<string, string[]>>();
  const badgeRows: Prisma.BadgeCreateManyInput[] = [];
  for (const s of sites) {
    const pools: Record<string, string[]> = { VISITOR: [], CONTRACTOR: [], SUPPLIER: [], TEMPORARY: [] };
    const plan = [["VISITOR", 40, level.ESCORT, "V"], ["CONTRACTOR", 30, level.MAINT, "C"], ["SUPPLIER", 20, level.CARRIER, "P"], ["TEMPORARY", 10, level.OFFICE, "T"]] as const;
    for (const [type, n, lvl, prefix] of plan) {
      for (let i = 1; i <= n; i++) {
        const id = rng.id("bdg");
        pools[type]!.push(id);
        badgeRows.push({ id, siteId: s.id, folio: `${s.code}-${prefix}${String(i).padStart(3, "0")}`, type, accessLevelId: lvl });
      }
    }
    badgesBySite.set(s.id, pools);
  }
  await insertMany("gafetes", badgeRows, (c) => prisma.badge.createMany({ data: c }));

  // ---------------- Usuarios ----------------
  console.log("Usuarios demo…");
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userRows: Prisma.UserCreateManyInput[] = [];
  const userSites: Prisma.UserSiteCreateManyInput[] = [];
  const userCps: Prisma.UserCheckpointCreateManyInput[] = [];
  const addUser = (username: string, name: string, roleKey: string, siteIds: string[] = [], cpIds: string[] = [], employeeId?: string) => {
    const id = `usr_${username.replace(/[^a-z0-9]/g, "_")}`;
    // Roles que exigen MFA quedan inscritos con el TOTP de demo (npm run demo:codigo)
    const mfa = mfaRequiredForRole(roleKey) ? { totpEnabled: true, totpSecret: encrypt(DEMO_TOTP_SECRET) } : {};
    userRows.push({ id, username, name, email: `${username}@demo-logistica.example.mx`, passwordHash, roleId: roleIds[roleKey]!, employeeId, passwordChangedAt: NOW, ...mfa });
    siteIds.forEach((siteId) => userSites.push({ userId: id, siteId }));
    cpIds.forEach((checkpointId) => userCps.push({ userId: id, checkpointId }));
    return id;
  };
  addUser("superadmin", "Administrador General", "SUPERADMIN");
  const securityManager = addUser("seguridad", "Responsable de Seguridad Corporativa", "SECURITY_MANAGER", sites.map((s) => s.id));
  addUser("auditor", "Auditor Interno", "AUDITOR");
  const supervisors = new Map<string, string>();
  const guardsByCp = new Map<string, string[]>();
  for (const s of sites) {
    const code = s.code.toLowerCase();
    supervisors.set(s.id, addUser(`supervisor.${code}`, `Supervisor de turno ${s.name}`, "SHIFT_SUPERVISOR", [s.id]));
    let n = 0;
    for (const cp of s.checkpoints) {
      const list: string[] = [];
      for (let sh = 0; sh < 3; sh++) {
        n++;
        list.push(addUser(`guardia.${code}${n}`, `${fullName().name}`, "GUARD", [s.id], [cp.id]));
      }
      guardsByCp.set(cp.id, list);
    }
    const host = employees.find((e) => e.siteId === s.id && e.dept.office && e.dept.name !== "Seguridad Patrimonial");
    if (host) addUser(`anfitrion.${code}`, host.name, "HOST", [s.id], [], host.id);
  }
  await prisma.user.createMany({ data: userRows });
  await prisma.userSite.createMany({ data: userSites });
  await prisma.userCheckpoint.createMany({ data: userCps });
  // Oficiales demo con PIN de caseta (solo vale en una tableta registrada, D-S01)
  for (const ids of guardsByCp.values()) {
    for (const id of ids) await prisma.user.update({ where: { id }, data: { pinHash: await hashPin(id, DEMO_GUARD_PIN), pinSetAt: NOW } });
  }
  console.log(`  · usuarios: ${userRows.length}`);

  // ---------------- Lista restringida ----------------
  const restrictedPeople = rng.shuffle([...visitors, ...contractorPeople]).slice(0, 8);
  const restrictedRows: Prisma.RestrictedEntryCreateManyInput[] = restrictedPeople.map((p, i) => ({
    targetType: "PERSON",
    personId: p.id,
    fullName: p.name,
    idNumber: p.idNumber,
    reason: rng.pick([
      "Sustracción de material comprobada en auditoría de inventario.",
      "Agresión verbal a personal de seguridad.",
      "Intento de ingreso con documentación apócrifa.",
      "Ingreso a zona restringida sin autorización en dos ocasiones.",
      "Baja por incumplimiento de reglamento de seguridad e higiene.",
    ]),
    level: i < 5 ? "BLOCK" : "REQUIRES_SUPERVISOR",
    siteId: i % 3 === 0 ? null : rng.pick(sites).id,
    validFrom: new Date(NOW_MS - rng.int(100, 400) * 86_400_000),
    validUntil: i % 4 === 0 ? new Date(NOW_MS + 365 * 86_400_000) : null,
    createdById: securityManager,
  }));
  const restrictedTractor = rng.pick(tractorsByCarrier.get(carriers[3]!.id)!);
  // La unidad bloqueada ya no opera
  tractorsByCarrier.set(carriers[3]!.id, tractorsByCarrier.get(carriers[3]!.id)!.filter((v) => v.id !== restrictedTractor.id));
  restrictedRows.push({
    targetType: "VEHICLE",
    plate: restrictedTractor.plate,
    reason: "Unidad involucrada en incidente de contaminación de carga.",
    level: "BLOCK",
    validFrom: new Date(NOW_MS - 60 * 86_400_000),
    createdById: securityManager,
  });
  restrictedRows.push({
    targetType: "COMPANY",
    companyId: contractors[2]!.id,
    rfc: contractors[2]!.rfc,
    reason: "Contrato suspendido por adeudos de IMSS (REPSE).",
    level: "REQUIRES_SUPERVISOR",
    validFrom: new Date(NOW_MS - 20 * 86_400_000),
    createdById: securityManager,
  });
  await prisma.restrictedEntry.createMany({ data: restrictedRows });
  const restrictedIds = new Set(restrictedPeople.map((p) => p.id));

  // =====================================================================
  // Operación de 90 días
  // =====================================================================
  console.log("Generando 90 días de operación…");
  const access: Prisma.AccessRecordCreateManyInput[] = [];
  const items: Prisma.DeclaredItemCreateManyInput[] = [];
  const vAccess: Prisma.VehicleAccessCreateManyInput[] = [];
  const trips: Prisma.UtilityTripCreateManyInput[] = [];
  const cargo: Prisma.CargoAccessCreateManyInput[] = [];
  const seals: Prisma.SealCreateManyInput[] = [];
  const inspections: Prisma.InspectionCreateManyInput[] = [];
  const inspItems: Prisma.InspectionItemCreateManyInput[] = [];
  const shipments: Prisma.ShipmentCreateManyInput[] = [];
  const yard: (Prisma.YardStayCreateManyInput & { id: string })[] = [];
  const alerts: Prisma.AlertCreateManyInput[] = [];
  const auths: Prisma.ExceptionAuthorizationCreateManyInput[] = [];
  const visits: Prisma.VisitCreateManyInput[] = [];
  const busy = new BusyTracker();
  const lostBadges = new Set<string>();
  const assignedBadges = new Set<string>();

  const guardFor = (cpId: string, when: Date, tz: string) => {
    const { hour } = siteHourAndWeekday(when, tz);
    const idx = hour >= 6 && hour < 14 ? 0 : hour >= 14 && hour < 22 ? 1 : 2;
    return guardsByCp.get(cpId)![idx]!;
  };
  /** Resuelve salida vs. "dentro ahora". Devuelve null si la entrada aún no ocurre. */
  const timing = (entry: Date, stayMin: number) => {
    if (entry.getTime() > NOW_MS) return null;
    const exitMs = entry.getTime() + stayMin * MIN;
    return exitMs <= NOW_MS ? { exit: new Date(exitMs), open: false } : { exit: null, open: true };
  };
  const resolvedAlert = (base: Omit<Prisma.AlertCreateManyInput, "status">, resolvedAt: Date | null, supervisor: string, resolution: string): Prisma.AlertCreateManyInput =>
    resolvedAt && resolvedAt.getTime() <= NOW_MS
      ? { ...base, status: "RESOLVED", acknowledgedAt: new Date(resolvedAt.getTime() - 5 * MIN), acknowledgedById: supervisor, resolvedAt, resolvedById: supervisor, resolution }
      : { ...base, status: rng.chance(0.5) ? "ACKNOWLEDGED" : "OPEN" };

  // Patio inicial
  const trailerAt = new Map<string, string | null>(); // trailerId → siteId en patio
  const yardPool = new Map<string, { stayId: string; trailerId: string; loaded: boolean; arrivedMs: number }[]>();
  const trailerQueue = rng.shuffle([...trailers]);
  for (const s of sites) {
    const pool: { stayId: string; trailerId: string; loaded: boolean; arrivedMs: number }[] = [];
    for (let i = 0; i < rng.int(14, 20); i++) {
      const t = trailerQueue.pop()!;
      const arrivedMs = NOW_MS - (DAYS + rng.int(1, 12)) * 86_400_000;
      const stayId = rng.id("ys");
      const loaded = rng.chance(0.4);
      yard.push({ id: stayId, siteId: s.id, trailerId: t.id, loaded, operationTypeId: loaded ? op.DOMESTIC : null, arrivedAt: new Date(arrivedMs), status: "IN_YARD", location: `Cajón ${rng.int(1, 60)}` });
      trailerAt.set(t.id, s.id);
      busy.take(t.id, arrivedMs, Number.POSITIVE_INFINITY);
      pool.push({ stayId, trailerId: t.id, loaded, arrivedMs });
    }
    yardPool.set(s.id, pool);
  }
  const yardIndex = new Map(yard.map((y) => [y.id, y]));
  const outsideTrailers = () => trailers.filter((t) => !trailerAt.get(t.id));

  let shipmentSeq = 0;
  const sealNumber = () => `${rng.letters(2)}${rng.digits(7)}`;

  for (let d = DAYS - 1; d >= 0; d--) {
  for (const s of sites) {
    const tz = s.tz;
    const supervisor = supervisors.get(s.id)!;
    const siteEmps = employees.filter((e) => e.siteId === s.id);
    const officeHosts = siteEmps.filter((e) => e.dept.office);
    const badges = badgesBySite.get(s.id)!;
    const utilities = utilitiesBySite.get(s.id)!;
    const cargoPerWeekday = s.code === "CUA" ? 38 : s.code === "ENS" ? 18 : 30;
    {
      const ymd = ymdOffset(tz, -d);
      const weekday = new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 = domingo
      const isSunday = weekday === 0;
      const isSaturday = weekday === 6;

      // ---------- Empleados ----------
      for (const e of siteEmps) {
        const p = e.shift === "office" ? (isSunday ? 0 : isSaturday ? 0.1 : 0.9) : isSunday ? 0.3 : isSaturday ? 0.55 : 0.88;
        if (!rng.chance(p)) continue;
        const startMin = e.shift === "office" ? 8 * 60 : [6 * 60, 14 * 60, 22 * 60][e.shift]!;
        const entry = at(ymd, startMin - rng.int(3, 28), tz);
        const stay = e.shift === "office" ? rng.int(540, 600) : rng.int(495, 540) + (rng.chance(0.06) ? rng.int(60, 240) : 0);
        const t = timing(entry, stay);
        if (!t) continue;
        const car = e.hasCar ? empCar.get(e.id) : undefined;
        const cp = car ? s.vehicleCp : s.pedestrianCp;
        const guard = guardFor(cp, entry, tz);
        let vehicleAccessId: string | undefined;
        if (car) {
          vehicleAccessId = rng.id("va");
          vAccess.push({
            id: vehicleAccessId,
            clientId: rng.uuid(),
            siteId: s.id,
            vehicleId: car.id,
            category: "EMPLOYEE",
            plate: car.plate,
            make: car.make,
            model: car.model,
            color: car.color,
            driverName: e.name,
            occupantCount: 1,
            occupantNames: [e.name],
            parkingSpot: `E-${rng.int(1, 120)}`,
            status: t.open ? "OPEN" : "CLOSED",
            entryAt: entry,
            exitAt: t.exit,
            entryCheckpointId: cp,
            exitCheckpointId: t.open ? null : cp,
            entryUserId: guard,
            exitUserId: t.exit ? guardFor(cp, t.exit, tz) : null,
          });
        }
        access.push({
          id: rng.id("ar"),
          clientId: rng.uuid(),
          siteId: s.id,
          personType: "EMPLOYEE",
          employeeId: e.id,
          fullNameSnapshot: e.name,
          accessLevelId: e.accessLevelId,
          vehicleAccessId,
          status: t.open ? "OPEN" : "CLOSED",
          entryAt: entry,
          exitAt: t.exit,
          entryCheckpointId: cp,
          exitCheckpointId: t.open ? null : cp,
          entryUserId: guard,
          exitUserId: t.exit ? guardFor(cp, t.exit, tz) : null,
        });
      }

      // ---------- Externos: visitantes, contratistas, proveedores ----------
      const externals: { type: "VISITOR" | "CONTRACTOR" | "SUPPLIER"; n: number }[] = [
        { type: "VISITOR", n: isSunday ? rng.int(0, 2) : isSaturday ? rng.int(1, 4) : rng.int(8, 16) },
        { type: "CONTRACTOR", n: isSunday ? rng.int(0, 2) : isSaturday ? rng.int(2, 5) : rng.int(5, 10) },
        { type: "SUPPLIER", n: isSunday ? 0 : isSaturday ? rng.int(1, 3) : rng.int(4, 9) },
      ];
      for (const { type, n } of externals) {
        for (let k = 0; k < n; k++) {
          const pool = type === "VISITOR" ? visitors : type === "CONTRACTOR" ? contractorPeople : supplierPeople;
          const person = rng.pick(pool);
          if (restrictedIds.has(person.id)) continue; // los intentos de restringidos se generan aparte
          const entryMin = type === "CONTRACTOR" ? rng.int(6 * 60 + 30, 9 * 60) : rng.int(8 * 60, 17 * 60);
          const entry = at(ymd, entryMin, tz);
          let stay = type === "VISITOR" ? clamp(rng.normal(95, 45), 20, 230) : type === "CONTRACTOR" ? rng.int(360, 600) : clamp(rng.normal(50, 20), 15, 150);
          const overstay = rng.chance(type === "VISITOR" ? 0.04 : 0.03);
          if (overstay) stay = LIMITS[type]! + rng.int(20, 150);
          const t = timing(entry, stay);
          if (!t) continue;
          const badgeType = type;
          const untilMs = t.open ? Number.POSITIVE_INFINITY : t.exit!.getTime();
          // Una persona externa no puede estar dentro dos veces a la vez (índice access_records_open_person_key)
          if (!busy.isFree(person.id, entry.getTime(), untilMs)) continue;
          const badgeId = busy.acquire(badges[badgeType]!.filter((b) => !lostBadges.has(b)), entry.getTime(), untilMs);
          if (!badgeId) continue;
          busy.take(person.id, entry.getTime(), untilMs);
          const cp = s.pedestrianCp;
          const host = type === "VISITOR" ? rng.pick(officeHosts) : rng.pick(siteEmps);
          const guard = guardFor(cp, entry, tz);
          const recordId = rng.id("ar");
          const badgeReturned = t.open ? null : !rng.chance(0.015);
          if (badgeReturned === false) lostBadges.add(badgeId);
          if (t.open) assignedBadges.add(badgeId);

          // Vehículo
          let vehicleAccessId: string | undefined;
          const car =
            type === "VISITOR" ? visitorCar.get(person.id) : rng.chance(type === "SUPPLIER" ? 0.6 : 0.5) ? rng.pick(companyCars.get(person.companyId!) ?? [null]) : null;
          if (car && busy.isFree(car.id, entry.getTime(), untilMs)) {
            busy.take(car.id, entry.getTime(), untilMs);
            vehicleAccessId = rng.id("va");
            vAccess.push({
              id: vehicleAccessId,
              clientId: rng.uuid(),
              siteId: s.id,
              vehicleId: car.id,
              category: type,
              plate: car.plate,
              make: car.make,
              model: car.model,
              color: car.color,
              driverName: person.name,
              occupantCount: 1,
              occupantNames: [person.name],
              checklist: { lucesOk: true, danosVisibles: rng.chance(0.05), revisionCajuela: true },
              parkingSpot: `V-${rng.int(1, 30)}`,
              status: t.open ? "OPEN" : "CLOSED",
              entryAt: entry,
              exitAt: t.exit,
              entryCheckpointId: s.vehicleCp,
              exitCheckpointId: t.open ? null : s.vehicleCp,
              entryUserId: guardFor(s.vehicleCp, entry, tz),
              exitUserId: t.exit ? guardFor(s.vehicleCp, t.exit, tz) : null,
            });
          }

          // Pre-registro
          let visitId: string | undefined;
          if (type === "VISITOR" && rng.chance(0.4)) {
            visitId = rng.id("vis");
            visits.push({
              id: visitId,
              siteId: s.id,
              hostEmployeeId: host.id,
              createdById: `usr_anfitrion_${s.code.toLowerCase()}`,
              personId: person.id,
              visitorName: person.name,
              visitorCompanyName: person.companyName,
              companyId: person.companyId,
              reasonId: `vr_${rng.int(0, VISIT_REASONS.length - 1)}`,
              scheduledStart: new Date(entry.getTime() - rng.int(0, 30) * MIN),
              scheduledEnd: new Date(entry.getTime() + 180 * MIN),
              qrToken: rng.hex(32),
              status: t.open ? "ARRIVED" : "COMPLETED",
            });
          }

          const hostConfirmed = type !== "VISITOR" || !rng.chance(0.04);
          access.push({
            id: recordId,
            clientId: rng.uuid(),
            siteId: s.id,
            personType: type,
            personId: person.id,
            fullNameSnapshot: person.name,
            companyId: person.companyId,
            companySnapshot: person.companyName,
            idTypeId: person.idTypeId,
            idNumber: person.idNumber,
            hostEmployeeId: host.id,
            hostConfirmedAt: hostConfirmed ? new Date(entry.getTime() + rng.int(2, 12) * MIN) : null,
            reasonId: `vr_${type === "CONTRACTOR" ? 8 : type === "SUPPLIER" ? 5 : rng.int(0, 4)}`,
            authorizedBy: host.name,
            badgeId,
            badgeReturned,
            accessLevelId: type === "VISITOR" ? (rng.chance(0.6) ? level.ESCORT : level.OFFICE) : type === "CONTRACTOR" ? level.MAINT : level.CARRIER,
            visitId,
            vehicleAccessId,
            status: t.open ? "OPEN" : "CLOSED",
            entryAt: entry,
            exitAt: t.exit,
            entryCheckpointId: cp,
            exitCheckpointId: t.open ? null : cp,
            entryUserId: guard,
            exitUserId: t.exit ? guardFor(cp, t.exit, tz) : null,
            privacyAcceptedAt: entry,
          });
          if ((type === "VISITOR" && rng.chance(0.25)) || (type === "CONTRACTOR" && rng.chance(0.6))) {
            items.push({
              accessRecordId: recordId,
              description: rng.pick(DECLARED_ITEMS),
              serialNumber: `SN${rng.hex(8).toUpperCase()}`,
              verifiedAtExit: t.open ? null : true,
            });
          }
          // Alertas asociadas
          if (overstay) {
            const limitAt = new Date(entry.getTime() + LIMITS[type]! * MIN);
            if (limitAt.getTime() <= NOW_MS) {
              alerts.push(
                resolvedAlert(
                  {
                    siteId: s.id,
                    checkpointId: cp,
                    type: "OVERSTAY",
                    severity: stay > LIMITS[type]! * 1.4 ? "HIGH" : "MEDIUM",
                    title: `Sobreestancia: ${person.name}`,
                    details: { limitMinutes: LIMITS[type], personType: type },
                    accessRecordId: recordId,
                    createdAt: limitAt,
                  },
                  t.exit,
                  supervisor,
                  "Se localizó a la persona y se escoltó a la salida.",
                ),
              );
            }
          }
          if (badgeReturned === false) {
            alerts.push(
              resolvedAlert(
                { siteId: s.id, checkpointId: cp, type: "BADGE_NOT_RETURNED", severity: "MEDIUM", title: `Gafete no devuelto por ${person.name}`, accessRecordId: recordId, createdAt: t.exit! },
                new Date(t.exit!.getTime() + 2 * 60 * MIN),
                supervisor,
                "Se notificó a la empresa y se marcó el gafete como extraviado.",
              ),
            );
          }
          if (!hostConfirmed) {
            alerts.push(
              resolvedAlert(
                { siteId: s.id, checkpointId: cp, type: "VISITOR_NO_HOST", severity: "MEDIUM", title: `Visitante sin anfitrión confirmado: ${person.name}`, accessRecordId: recordId, createdAt: new Date(entry.getTime() + 15 * MIN) },
                t.exit ?? null,
                supervisor,
                "El anfitrión confirmó por teléfono con el supervisor.",
              ),
            );
          }
        }
      }

      // ---------- Intentos de personas en lista restringida ----------
      if (rng.chance(d === 0 ? 1 : 0.08) && (d !== 0 || s.code === "MXL")) {
        const person = rng.pick(restrictedPeople);
        const entry = at(ymd, rng.int(8 * 60, 16 * 60), tz);
        const when = entry.getTime() > NOW_MS ? new Date(NOW_MS - rng.int(10, 60) * MIN) : entry;
        const recordId = rng.id("ar");
        access.push({
          id: recordId,
          clientId: rng.uuid(),
          siteId: s.id,
          personType: person.type,
          personId: person.id,
          fullNameSnapshot: person.name,
          companyId: person.companyId,
          companySnapshot: person.companyName,
          idTypeId: person.idTypeId,
          idNumber: person.idNumber,
          status: "DENIED",
          entryAt: when,
          exitAt: when,
          entryCheckpointId: s.pedestrianCp,
          exitCheckpointId: s.pedestrianCp,
          entryUserId: guardFor(s.pedestrianCp, when, tz),
          exitUserId: guardFor(s.pedestrianCp, when, tz),
          notes: "Ingreso rechazado: coincidencia con lista restringida.",
        });
        alerts.push(
          resolvedAlert(
            { siteId: s.id, checkpointId: s.pedestrianCp, type: "RESTRICTED_MATCH", severity: "CRITICAL", title: `Lista restringida: ${person.name}`, details: { idNumber: maskTail(person.idNumber) }, accessRecordId: recordId, createdAt: when },
            d === 0 ? null : new Date(when.getTime() + rng.int(10, 40) * MIN),
            supervisor,
            "Se negó el acceso y se informó al Responsable de Seguridad.",
          ),
        );
      }

      // ---------- Utilitarios ----------
      if (!isSunday) {
        for (let k = 0; k < (isSaturday ? rng.int(0, 2) : rng.int(3, 6)); k++) {
          const departed = at(ymd, rng.int(8 * 60, 15 * 60), tz);
          if (departed.getTime() > NOW_MS) continue;
          const durationMin = rng.int(60, 300);
          const overdue = rng.chance(0.03);
          const realDuration = overdue ? durationMin + rng.int(90, 240) : durationMin + rng.int(-20, 20);
          const t = timing(departed, realDuration);
          if (!t) continue;
          const veh = busy.acquire(utilities.map((u) => u.id), departed.getTime(), t.open ? Number.POSITIVE_INFINITY : t.exit!.getTime());
          if (!veh) continue;
          const odo = rng.int(15000, 180000);
          const tripId = rng.id("ut");
          const expectedReturnAt = new Date(departed.getTime() + durationMin * MIN);
          trips.push({
            id: tripId,
            clientId: rng.uuid(),
            siteId: s.id,
            vehicleId: veh,
            responsibleEmployeeId: rng.pick(siteEmps).id,
            destination: rng.pick(["Aduana", "Proveedor de refacciones", "Banco", "Sitio cliente", "Oficinas corporativas", "Taller externo", "Paquetería"]),
            authorizedBy: rng.pick(officeHosts).name,
            expectedReturnAt,
            departedAt: departed,
            returnedAt: t.exit,
            odometerOut: odo,
            odometerIn: t.exit ? odo + rng.int(8, 140) : null,
            fuelOut: rng.int(40, 100),
            fuelIn: t.exit ? rng.int(20, 90) : null,
            status: t.open ? "OPEN" : "CLOSED",
            departureCheckpointId: s.vehicleCp,
            returnCheckpointId: t.exit ? s.vehicleCp : null,
            departureUserId: guardFor(s.vehicleCp, departed, tz),
            returnUserId: t.exit ? guardFor(s.vehicleCp, t.exit, tz) : null,
          });
          if (overdue && expectedReturnAt.getTime() < NOW_MS) {
            alerts.push(
              resolvedAlert(
                { siteId: s.id, checkpointId: s.vehicleCp, type: "UTILITY_OVERDUE", severity: "MEDIUM", title: `Utilitario sin regreso en tiempo estimado`, details: { tripId }, createdAt: new Date(expectedReturnAt.getTime() + 30 * MIN) },
                t.exit,
                supervisor,
                "El responsable reportó retraso por tráfico; regresó sin novedad.",
              ),
            );
          }
        }
      }

      // ---------- Transporte de carga ----------
      const nCargo = isSunday ? rng.int(4, 9) : isSaturday ? rng.int(10, 16) : cargoPerWeekday + rng.int(-6, 6);
      const entries = Array.from({ length: nCargo }, () => {
        // Más llegadas en horario diurno
        const hour = rng.weighted([[0, 1], [2, 1], [4, 2], [6, 5], [8, 6], [10, 6], [12, 5], [14, 5], [16, 4], [18, 3], [20, 2], [22, 1]] as const);
        return hour * 60 + rng.int(0, 119);
      }).sort((a, b) => a - b);

      for (const entryMin of entries) {
        const entry = at(ymd, entryMin, tz);
        if (entry.getTime() > NOW_MS) continue;
        const carrier = rng.pick(carriers);
        const driverPool = driversByCarrier.get(carrier.id)!;
        const tractors = tractorsByCarrier.get(carrier.id)!;
        let mv = rng.weighted([["LOAD", 34], ["UNLOAD", 34], ["EMPTY", 10], ["TRAILER_SWAP", 13], ["YARD_MOVE", 9]] as const);
        const pool = yardPool.get(s.id)!;
        if (mv === "TRAILER_SWAP" && pool.length === 0) mv = "UNLOAD";
        const operation = s.border ? (rng.chance(0.55) ? op.EXPORT : op.DOMESTIC) : rng.chance(0.2) ? op.EXPORT : op.DOMESTIC;

        // Duraciones (min)
        const toDock = rng.int(10, 45);
        const atDock = mv === "LOAD" || mv === "UNLOAD" ? rng.int(60, 200) : 0;
        const afterDock = rng.int(10, 35);
        let stay = mv === "YARD_MOVE" ? rng.int(20, 50) : mv === "EMPTY" || mv === "TRAILER_SWAP" ? rng.int(25, 70) : toDock + atDock + afterDock;
        const overstay = rng.chance(0.03);
        if (overstay) stay = 480 + rng.int(30, 200);
        const t = timing(entry, stay);
        if (!t) continue;
        const untilMs = t.open ? Number.POSITIVE_INFINITY : t.exit!.getTime();
        const tractorId = busy.acquire(tractors.map((x) => x.id), entry.getTime(), untilMs);
        const driverId = busy.acquire(driverPool.map((x) => x.id), entry.getTime(), untilMs);
        if (!tractorId || !driverId) continue;
        const tractor = vehicles.find((v) => v.id === tractorId)!;
        const driver = persons.find((p) => p.id === driverId)!;

        // Remolque de entrada
        let entryTrailer: Trl | null = null;
        let hookPick: { stayId: string; trailerId: string; loaded: boolean; arrivedMs: number } | null = null;
        if (mv === "LOAD" && pool.length > 0 && rng.chance(pool.length > 28 ? 0.9 : pool.length < 10 ? 0.1 : 0.45)) {
          const idx = pool.findIndex((y) => !y.loaded && y.arrivedMs < entry.getTime());
          if (idx >= 0) hookPick = pool.splice(idx, 1)[0]!;
        }
        if (mv !== "YARD_MOVE" && !hookPick) {
          const candidates = outsideTrailers();
          const tid = busy.acquire(candidates.map((x) => x.id), entry.getTime(), untilMs);
          entryTrailer = tid ? trailers.find((x) => x.id === tid)! : null;
          if (!entryTrailer) {
            busy.setEnd(tractorId, entry.getTime(), 0);
            busy.setEnd(driverId, entry.getTime(), 0);
            if (hookPick) pool.push(hookPick);
            continue;
          }
        }
        const loadedOnEntry = mv === "UNLOAD" ? true : mv === "TRAILER_SWAP" ? rng.chance(0.5) : false;
        const cargoId = rng.id("ca");
        const exitCp = s.cargoOutCp;
        const dock = mv === "LOAD" || mv === "UNLOAD" ? rng.pick(s.docks) : null;
        const dockArrivalMs = entry.getTime() + toDock * MIN;
        const dockReleasedMs = dockArrivalMs + atDock * MIN;

        // Embarque
        let shipmentId: string | null = null;
        let shipmentCode: string | null = null;
        const entrySeals: string[] = loadedOnEntry ? [sealNumber(), sealNumber()] : [];
        if (mv === "LOAD" || mv === "UNLOAD") {
          shipmentSeq++;
          shipmentId = rng.id("shp");
          shipmentCode = `EMB-${s.code}-${String(shipmentSeq).padStart(6, "0")}`;
          shipments.push({
            id: shipmentId,
            siteId: s.id,
            code: shipmentCode,
            customerRef: `PO-${rng.digits(7)}`,
            bolNumber: rng.chance(0.7) ? `CP-${rng.digits(8)}` : null,
            operationTypeId: operation,
            documentedSeals: entrySeals,
          });
        }

        // Inspección de 17 puntos (entrada)
        const rejected = rng.chance(0.025);
        const inspectionId = rng.id("ins");
        const inspector = guardFor(s.cargoInCp, entry, tz);
        inspections.push({ id: inspectionId, cargoAccessId: cargoId, phase: "ENTRY", result: rejected ? "REJECTED" : "APPROVED", performedById: inspector, performedAt: new Date(entry.getTime() + 4 * MIN) });
        const badPoints = rejected ? new Set([rng.int(1, INSPECTION_POINTS), rng.int(1, INSPECTION_POINTS)]) : new Set<number>();
        for (let pt = 1; pt <= INSPECTION_POINTS; pt++) {
          inspItems.push({ inspectionId, point: pt, ok: !badPoints.has(pt), notes: badPoints.has(pt) ? rng.pick(["Compartimento con modificación no documentada", "Soldadura reciente sin explicación", "Panel flojo", "Residuos de sustancia desconocida"]) : null });
        }

        if (rejected) {
          // Unidad rechazada: no ingresa
          const deniedAt = new Date(entry.getTime() + 15 * MIN);
          cargo.push({
            id: cargoId,
            clientId: rng.uuid(),
            siteId: s.id,
            driverPersonId: driver.id,
            driverName: driver.name,
            licenseNumber: driver.licenseNumber!,
            licenseExpiresAt: driver.licenseExpiresAt,
            carrierCompanyId: carrier.id,
            carrierSnapshot: carrier.tradeName,
            tractorVehicleId: tractor.id,
            tractorPlate: tractor.plate,
            tractorEconomic: tractor.economic,
            entryTrailerId: entryTrailer?.id,
            entryTrailerPlate: entryTrailer?.plate,
            entryTrailerEconomic: entryTrailer?.economic,
            containerNumber: entryTrailer?.container,
            movementTypeId: movement[mv],
            operationTypeId: operation,
            shipmentId,
            shipmentCode,
            loadedOnEntry,
            status: "DENIED",
            entryAt: entry,
            exitAt: deniedAt,
            entryCheckpointId: s.cargoInCp,
            exitCheckpointId: s.cargoInCp,
            entryUserId: inspector,
            exitUserId: inspector,
            notes: "Inspección de 17 puntos rechazada; la unidad no ingresó.",
          });
          if (hookPick) pool.push(hookPick);
          busy.setEnd(tractorId, entry.getTime(), deniedAt.getTime());
          busy.setEnd(driverId, entry.getTime(), deniedAt.getTime());
          if (entryTrailer) busy.setEnd(entryTrailer.id, entry.getTime(), deniedAt.getTime());
          alerts.push(
            resolvedAlert(
              { siteId: s.id, checkpointId: s.cargoInCp, type: "INSPECTION_REJECTED", severity: "HIGH", title: `Inspección rechazada: tracto ${tractor.economic} (${tractor.plate})`, cargoAccessId: cargoId, createdAt: new Date(entry.getTime() + 6 * MIN) },
              new Date(deniedAt.getTime() + 20 * MIN),
              supervisor,
              "Unidad rechazada y reportada al transportista.",
            ),
          );
          continue;
        }

        // Sellos
        for (const [i, num] of entrySeals.entries()) {
          seals.push({ cargoAccessId: cargoId, phase: "ENTRY", number: num, type: i === 0 ? "BOLT" : "CABLE", position: i === 0 ? "Puerta derecha" : "Puerta izquierda", matches: true, recordedById: inspector, recordedAt: new Date(entry.getTime() + 3 * MIN) });
        }
        const loadedOnExit = mv === "LOAD" ? true : mv === "UNLOAD" ? false : mv === "TRAILER_SWAP" ? rng.chance(0.5) : false;
        const exitStatus = t.open ? "OPEN" : "CLOSED";
        let sealMismatch = false;
        if (mv === "LOAD" && dockReleasedMs <= NOW_MS) {
          const loadingSeals = [sealNumber(), sealNumber()];
          loadingSeals.forEach((num, i) =>
            seals.push({ cargoAccessId: cargoId, phase: "LOADING", number: num, type: i === 0 ? "BOLT" : "CABLE", position: i === 0 ? "Puerta derecha" : "Puerta izquierda", recordedById: supervisor, recordedAt: new Date(dockReleasedMs) }),
          );
          if (t.exit) {
            sealMismatch = rng.chance(0.02);
            loadingSeals.forEach((num, i) => {
              const exitNum = sealMismatch && i === 1 ? sealNumber() : num;
              seals.push({ cargoAccessId: cargoId, phase: "EXIT", number: exitNum, type: i === 0 ? "BOLT" : "CABLE", position: i === 0 ? "Puerta derecha" : "Puerta izquierda", matches: exitNum === num, recordedById: guardFor(exitCp, t.exit!, tz), recordedAt: new Date(t.exit!.getTime() - 5 * MIN) });
            });
            // Inspección de salida
            const exitInsp = rng.id("ins");
            inspections.push({ id: exitInsp, cargoAccessId: cargoId, phase: "EXIT", result: "APPROVED", performedById: guardFor(exitCp, t.exit, tz), performedAt: new Date(t.exit.getTime() - 8 * MIN) });
            for (let pt = 1; pt <= INSPECTION_POINTS; pt++) inspItems.push({ inspectionId: exitInsp, point: pt, ok: true });
          }
        }
        if (sealMismatch) {
          // Salida bloqueada hasta liberación del supervisor
          const blockedAt = new Date(t.exit!.getTime() - 4 * MIN);
          const releaseAt = t.exit!;
          alerts.push(
            resolvedAlert(
              { siteId: s.id, checkpointId: exitCp, type: "SEAL_MISMATCH", severity: "CRITICAL", title: `Sello de salida no coincide: ${tractor.economic} / ${shipmentCode}`, cargoAccessId: cargoId, createdAt: blockedAt },
              releaseAt,
              supervisor,
              "Se verificó con el andén: sello reemplazado por daño durante la carga; se documentó con fotos.",
            ),
          );
          auths.push({ siteId: s.id, type: "SEAL_RELEASE", entityType: "CargoAccess", entityId: cargoId, justification: "Sello dañado en andén, reemplazo documentado por supervisor de operaciones con evidencia fotográfica.", requestedById: guardFor(exitCp, blockedAt, tz), grantedById: supervisor, createdAt: releaseAt });
        }

        // Patio: drop & hook
        let exitTrailer: Trl | null = mv === "LOAD" || mv === "UNLOAD" ? entryTrailer : null;
        if (hookPick) {
          const pick = hookPick;
          {
            const stay = yardIndex.get(pick.stayId)!;
            stay.status = "DEPARTED";
            stay.departedAt = t.exit ?? new Date(Math.min(dockArrivalMs, NOW_MS));
            stay.departureCargoAccessId = cargoId;
            trailerAt.set(pick.trailerId, null);
            exitTrailer = trailers.find((x) => x.id === pick.trailerId)!;
            busy.closeOpen(pick.trailerId, entry.getTime());
            busy.take(pick.trailerId, entry.getTime(), untilMs);
          }
        }
        if ((mv === "EMPTY" || mv === "TRAILER_SWAP") && entryTrailer) {
          const stayId = rng.id("ys");
          const ys = { id: stayId, siteId: s.id, trailerId: entryTrailer.id, loaded: loadedOnEntry, operationTypeId: loadedOnEntry ? operation : null, arrivedAt: new Date(entry.getTime() + 15 * MIN), arrivalCargoAccessId: cargoId, status: "IN_YARD" as const, location: `Cajón ${rng.int(1, 60)}` };
          yard.push(ys);
          yardIndex.set(stayId, ys);
          trailerAt.set(entryTrailer.id, s.id);
          busy.setEnd(entryTrailer.id, entry.getTime(), 0);
          busy.take(entryTrailer.id, entry.getTime(), Number.POSITIVE_INFINITY);
          if (mv === "TRAILER_SWAP" && t.exit) {
            const idx = pool.findIndex((y) => y.arrivedMs < entry.getTime());
            if (idx >= 0) {
              const pick = pool.splice(idx, 1)[0]!;
              const old = yardIndex.get(pick.stayId)!;
              old.status = "DEPARTED";
              old.departedAt = t.exit;
              old.departureCargoAccessId = cargoId;
              trailerAt.set(pick.trailerId, null);
              busy.closeOpen(pick.trailerId, t.exit.getTime());
              exitTrailer = trailers.find((x) => x.id === pick.trailerId)!;
            }
          }
          pool.push({ stayId, trailerId: entryTrailer.id, loaded: loadedOnEntry, arrivedMs: entry.getTime() + 15 * MIN });
        }

        const companions = rng.chance(0.06) ? [{ name: fullName().name, idType: "INE", idNumber: `${rng.letters(6)}${rng.digits(8)}H${rng.digits(3)}` }] : [];
        cargo.push({
          id: cargoId,
          clientId: rng.uuid(),
          siteId: s.id,
          driverPersonId: driver.id,
          driverName: driver.name,
          licenseNumber: driver.licenseNumber!,
          licenseExpiresAt: driver.licenseExpiresAt,
          carrierCompanyId: carrier.id,
          carrierSnapshot: carrier.tradeName,
          tractorVehicleId: tractor.id,
          tractorPlate: tractor.plate,
          tractorEconomic: tractor.economic,
          entryTrailerId: entryTrailer?.id,
          entryTrailerPlate: entryTrailer?.plate,
          entryTrailerEconomic: entryTrailer?.economic,
          exitTrailerId: t.exit ? exitTrailer?.id : null,
          exitTrailerPlate: t.exit ? exitTrailer?.plate : null,
          exitTrailerEconomic: t.exit ? exitTrailer?.economic : null,
          containerNumber: (entryTrailer ?? exitTrailer)?.container,
          movementTypeId: movement[mv],
          operationTypeId: operation,
          shipmentId,
          shipmentCode,
          customerRef: shipmentId ? `PO-${rng.digits(7)}` : null,
          loadedOnEntry,
          loadedOnExit: t.exit ? loadedOnExit : null,
          dockId: dock,
          dockArrivalAt: dock && dockArrivalMs <= NOW_MS ? new Date(dockArrivalMs) : null,
          dockReleasedAt: dock && dockReleasedMs <= NOW_MS ? new Date(dockReleasedMs) : null,
          companions,
          status: exitStatus,
          entryAt: entry,
          exitAt: t.exit,
          entryCheckpointId: s.cargoInCp,
          exitCheckpointId: t.exit ? exitCp : null,
          entryUserId: inspector,
          exitUserId: t.exit ? guardFor(exitCp, t.exit, tz) : null,
        });
        // Chofer y acompañantes cuentan como personas dentro
        for (const who of [{ name: driver.name, personId: driver.id, idNumber: driver.licenseNumber! }, ...companions.map((c) => ({ name: c.name, personId: undefined, idNumber: c.idNumber }))]) {
          access.push({
            id: rng.id("ar"),
            clientId: rng.uuid(),
            siteId: s.id,
            personType: "DRIVER",
            personId: who.personId,
            fullNameSnapshot: who.name,
            companyId: carrier.id,
            companySnapshot: carrier.tradeName,
            idTypeId: who.personId ? "idt_LIC_FEDERAL" : "idt_INE",
            idNumber: who.idNumber,
            accessLevelId: level.CARRIER,
            cargoAccessId: cargoId,
            status: t.open ? "OPEN" : "CLOSED",
            entryAt: entry,
            exitAt: t.exit,
            entryCheckpointId: s.cargoInCp,
            exitCheckpointId: t.exit ? exitCp : null,
            entryUserId: inspector,
            exitUserId: t.exit ? guardFor(exitCp, t.exit, tz) : null,
            privacyAcceptedAt: entry,
          });
        }
        if (overstay && entry.getTime() + 480 * MIN <= NOW_MS) {
          alerts.push(
            resolvedAlert(
              { siteId: s.id, type: "OVERSTAY", severity: "HIGH", title: `Sobreestancia de unidad ${tractor.economic} (${tractor.plate})`, cargoAccessId: cargoId, createdAt: new Date(entry.getTime() + 480 * MIN) },
              t.exit,
              supervisor,
              "Retraso en andén por falta de documentación del cliente.",
            ),
          );
        }
      }

      // ---------- Choferes con licencia vencida (rechazo) ----------
      if (expiredDrivers.length && rng.chance(0.07)) {
        const driver = rng.pick(expiredDrivers);
        const when = at(ymd, rng.int(7 * 60, 18 * 60), tz);
        if (when.getTime() <= NOW_MS) {
          const carrier = companies.find((c) => c.id === driver.companyId)!;
          const tractor = rng.pick(tractorsByCarrier.get(carrier.id)!);
          if (busy.isFree(tractor.id, when.getTime(), when.getTime() + 15 * MIN)) {
            busy.take(tractor.id, when.getTime(), when.getTime() + 15 * MIN);
            const cargoId = rng.id("ca");
            cargo.push({
              id: cargoId,
              clientId: rng.uuid(),
              siteId: s.id,
              driverPersonId: driver.id,
              driverName: driver.name,
              licenseNumber: driver.licenseNumber!,
              licenseExpiresAt: driver.licenseExpiresAt,
              carrierCompanyId: carrier.id,
              carrierSnapshot: carrier.tradeName,
              tractorVehicleId: tractor.id,
              tractorPlate: tractor.plate,
              tractorEconomic: tractor.economic,
              movementTypeId: movement.UNLOAD,
              operationTypeId: op.DOMESTIC,
              loadedOnEntry: true,
              status: "DENIED",
              entryAt: when,
              exitAt: when,
              entryCheckpointId: s.cargoInCp,
              exitCheckpointId: s.cargoInCp,
              entryUserId: guardFor(s.cargoInCp, when, tz),
              exitUserId: guardFor(s.cargoInCp, when, tz),
              notes: "Licencia federal vencida: ingreso rechazado.",
            });
            alerts.push(
              resolvedAlert(
                { siteId: s.id, checkpointId: s.cargoInCp, type: "EXPIRED_DOCUMENT", severity: "HIGH", title: `Licencia federal vencida: ${driver.name}`, cargoAccessId: cargoId, details: { licenseNumber: driver.licenseNumber }, createdAt: when },
                new Date(when.getTime() + 30 * MIN),
                supervisor,
                "Se rechazó el ingreso; el transportista envió otro operador.",
              ),
            );
          }
        }
      }

      // ---------- Ingreso fuera de horario ----------
      if (rng.chance(0.05)) {
        const when = at(ymd, rng.int(23 * 60 + 35, 23 * 60 + 58), tz);
        if (when.getTime() <= NOW_MS) {
          alerts.push(
            resolvedAlert(
              { siteId: s.id, checkpointId: s.pedestrianCp, type: "OFF_HOURS_ENTRY", severity: "MEDIUM", title: "Ingreso de proveedor fuera de horario permitido", createdAt: when },
              new Date(when.getTime() + 25 * MIN),
              supervisor,
              "Entrega urgente autorizada por gerencia de sitio.",
            ),
          );
        }
      }
    }
  }
  }

  // ---------- Citas programadas (para probar el QR en caseta) ----------
  for (const s of sites) {
    const host = employees.find((e) => e.siteId === s.id && e.dept.office && e.dept.name !== "Seguridad Patrimonial");
    if (!host) continue;
    const tomorrow = ymdOffset(s.tz, 1);
    const slots: [Date, Date][] = [
      [new Date(NOW_MS - 30 * MIN), new Date(NOW_MS + 4 * 60 * MIN)],
      [new Date(NOW_MS + 60 * MIN), new Date(NOW_MS + 5 * 60 * MIN)],
      [at(tomorrow, 9 * 60, s.tz), at(tomorrow, 11 * 60, s.tz)],
      [at(tomorrow, 15 * 60, s.tz), at(tomorrow, 17 * 60, s.tz)],
    ];
    for (const [start, end] of slots) {
      const co = rng.pick(companies);
      visits.push({
        id: rng.id("vis"),
        siteId: s.id,
        hostEmployeeId: host.id,
        createdById: `usr_anfitrion_${s.code.toLowerCase()}`,
        visitorName: fullName().name,
        companyId: co.id,
        reasonId: `vr_${rng.int(0, 4)}`,
        scheduledStart: start,
        scheduledEnd: end,
        qrToken: rng.hex(32),
        status: "SCHEDULED",
      });
    }
  }

  // ---------------- Escritura masiva ----------------
  console.log("Guardando operación…");
  await insertMany("pre-registros", visits, (c) => prisma.visit.createMany({ data: c }));
  await insertMany("embarques", shipments, (c) => prisma.shipment.createMany({ data: c }));
  await insertMany("vehículos ligeros", vAccess, (c) => prisma.vehicleAccess.createMany({ data: c }));
  await insertMany("salidas de utilitarios", trips, (c) => prisma.utilityTrip.createMany({ data: c }));
  await insertMany("transporte de carga", cargo, (c) => prisma.cargoAccess.createMany({ data: c }));
  // Demo de campos personalizados (C7): «Orden de compra» en algunos proveedores históricos
  let oc = 0;
  for (const a of access) if (a.personType === "SUPPLIER" && rng.chance(0.6)) a.customFields = { orden_compra: `OC-${String(240000 + ++oc).padStart(6, "0")}` };
  await insertMany("registros de personas", access, (c) => prisma.accessRecord.createMany({ data: c }), 3000);
  await insertMany("pertenencias declaradas", items, (c) => prisma.declaredItem.createMany({ data: c }));
  await insertMany("sellos", seals, (c) => prisma.seal.createMany({ data: c }));
  await insertMany("inspecciones", inspections, (c) => prisma.inspection.createMany({ data: c }));
  await insertMany("puntos de inspección", inspItems, (c) => prisma.inspectionItem.createMany({ data: c }), 5000);
  await insertMany("estancias en patio", yard, (c) => prisma.yardStay.createMany({ data: c }));
  // Las alertas de la demo se consideran ya notificadas (el despachador no les manda correo)
  await insertMany("alertas", alerts.map((a) => ({ ...a, notifiedAt: a.createdAt ?? new Date() })), (c) => prisma.alert.createMany({ data: c }));
  await insertMany("autorizaciones de excepción", auths, (c) => prisma.exceptionAuthorization.createMany({ data: c }));

  // Estado final de gafetes y remolques
  await prisma.badge.updateMany({ where: { id: { in: [...lostBadges] } }, data: { status: "LOST" } });
  await prisma.badge.updateMany({ where: { id: { in: [...assignedBadges].filter((b) => !lostBadges.has(b)) } }, data: { status: "ASSIGNED" } });
  if (badgeRows.length) await prisma.badge.update({ where: { id: badgeRows[badgeRows.length - 1]!.id }, data: { status: "DAMAGED" } });
  const inYard = yard.filter((y) => y.status === "IN_YARD");
  for (const y of inYard) await prisma.trailer.update({ where: { id: y.trailerId }, data: { yardStatus: "IN_YARD", currentSiteId: y.siteId } });

  // Reportes programados de ejemplo (destinatarios ficticios: los dominios example.* nunca se envían)
  const mxl = sites.find((s) => s.code === "MXL") ?? sites[0]!;
  await prisma.scheduledReport.createMany({
    data: [
      {
        name: `Resumen diario ${mxl.name}`,
        frequency: "DAILY",
        format: "pdf",
        hour: 7,
        timezone: mxl.tz,
        filters: { sitio: mxl.id },
        recipients: ["gerencia.seguridad@demo-logistica.example.mx"],
        nextRunAt: computeNextRun("DAILY", 7, mxl.tz, NOW),
        createdById: securityManager,
      },
      {
        name: "Semanal corporativo",
        frequency: "WEEKLY",
        format: "xlsx",
        hour: 8,
        timezone: sites[0]!.tz,
        filters: {},
        recipients: ["direccion.operaciones@demo-logistica.example.mx", "auditoria@demo-logistica.example.mx"],
        nextRunAt: computeNextRun("WEEKLY", 8, sites[0]!.tz, NOW),
        createdById: securityManager,
      },
    ],
  });
  console.log("  · reportes programados: 2");

  // Bitácora: una entrada que documenta la carga de datos demo
  const auditRow = {
    at: new Date(),
    userId: null,
    action: "IMPORT",
    entityType: "Seed",
    entityId: null,
    before: null,
    after: { seed: Number(process.env.SEED_RANDOM ?? 20260101), days: DAYS, accessRecords: access.length, cargo: cargo.length },
    ip: null,
    userAgent: "prisma-seed",
    deviceId: null,
    prevHash: null,
  };
  await prisma.auditLog.create({ data: { ...auditRow, before: Prisma.JsonNull, hash: computeAuditHash(auditRow) } });

  await seedDemoConfiguration(sites);
  await seedPensionYard(sites, roleIds, passwordHash);

  // Datos personales sensibles cifrados por sobre + índice ciego (SEC-013)
  console.log("Cifrando campos sensibles…");
  await encryptExistingFields(prisma, console.log);

  console.log(`\nListo en ${((Date.now() - t0) / 1000).toFixed(1)} s. Contraseña de todos los usuarios demo: ${DEMO_PASSWORD}`);
  console.log("Administradores, seguridad, supervisores y auditor piden código 2FA: npm run demo:codigo");
  console.log(`Oficiales: solo desde una tableta registrada (Administración → Tabletas de caseta), con PIN ${DEMO_GUARD_PIN} o la contraseña`);
  console.log("Usuarios: superadmin, seguridad, auditor, supervisor.{mxl,tij,ens,cua}, guardia.mxl1…, anfitrion.mxl…, embarques.mxl");
  console.log("Patio pensión de demo: Mexicali, Caseta 4 (oficiales guardia.mxl10…12)");
}

/**
 * Configuración de demostración (docs/MANUAL_CONFIGURACION.md): una caseta con un módulo apagado, un
 * horario de carga, un catálogo personalizado con campos y un campo personalizado en proveedores.
 */
async function seedDemoConfiguration(sites: { id: string; code: string; checkpoints: { id: string; code: string }[] }[]) {
  console.log("Configuración de demostración (módulos, catálogo y campo personalizados)…");
  const cp = (site: string, code: string) => sites.find((s) => s.code === site)!.checkpoints.find((c) => c.code === code)!;
  const mxl = sites.find((s) => s.code === "MXL")!;
  const tij = sites.find((s) => s.code === "TIJ")!;
  const mxlC3 = cp("MXL", "C3");
  const tijC2 = cp("TIJ", "C2");
  const settings = [
    { moduleKey: "pedestrian", level: "CHECKPOINT" as const, targetId: mxlC3.id, siteId: mxl.id, state: "INACTIVE" as const, schedule: undefined, reason: "Caseta exclusiva de carga: sin acceso peatonal" },
    { moduleKey: "cargo", level: "CHECKPOINT" as const, targetId: tijC2.id, siteId: tij.id, state: "ACTIVE" as const, schedule: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "06:00", to: "22:00" }], reason: "Recepción de carga de 06:00 a 22:00" },
  ];
  for (const st of settings) {
    await prisma.moduleSetting.create({ data: { ...st, schedule: st.schedule ?? Prisma.JsonNull } });
    await prisma.configChange.create({ data: { entityType: "ModuleSetting", entityId: `${st.moduleKey}|${st.level}|${st.targetId}`, action: "SET", after: { state: st.state, schedule: st.schedule ?? null }, reason: st.reason, siteId: st.siteId } });
  }
  await prisma.configVersion.update({ where: { id: 1 }, data: { version: { increment: 1 } } });

  // Catálogo personalizado con jerarquía: Clientes → Andenes del cliente
  const clients = await prisma.customCatalog.create({ data: { key: "clientes", name: "Clientes", description: "Clientes del centro de distribución" } });
  const clientValues = [];
  const clientSeed: [string, string][] = [["ACME", "Abarrotes del Norte"], ["FRIO", "Congelados del Pacífico"], ["ELEC", "Electrónica Fronteriza"]];
  for (const [i, [code, label]] of clientSeed.entries()) {
    clientValues.push(await prisma.customCatalogValue.create({ data: { catalogId: clients.id, code, label, sortOrder: (i + 1) * 10 } }));
  }
  const docks = await prisma.customCatalog.create({ data: { key: "andenes_cliente", name: "Andenes del cliente", description: "Andenes asignados por cliente en cada sitio", scope: "SITE", parentCatalogId: clients.id, schemaVersion: 4 } });
  await prisma.customCatalogField.create({ data: { catalogId: docks.id, key: "cliente", label: "Cliente", type: "LIST", listCatalogKey: "clientes", required: true, sortOrder: 10 } });
  await prisma.customCatalogField.create({ data: { catalogId: docks.id, key: "capacidad", label: "Capacidad (t)", type: "NUMBER", required: true, validation: { min: 1, max: 80 }, sortOrder: 20 } });
  await prisma.customCatalogField.create({ data: { catalogId: docks.id, key: "refrigerado", label: "Refrigerado", type: "BOOLEAN", sortOrder: 30 } });
  for (const [i, s] of [mxl, tij].entries()) {
    for (let n = 1; n <= 3; n++) {
      const c = clientValues[(n + i) % clientValues.length]!;
      await prisma.customCatalogValue.create({
        data: { catalogId: docks.id, parentValueId: c.id, siteId: s.id, code: `${s.code}-A${n}`, label: `Andén ${n} · ${c.label}`, data: { cliente: c.code, capacidad: 20 + n * 5, refrigerado: c.code === "FRIO" }, schemaVersion: 4, sortOrder: n * 10 },
      });
    }
  }

  // Campo personalizado: «Orden de compra» en proveedores (obligatorio en toda la organización)
  const po = await prisma.customFieldDefinition.create({
    data: { entity: "ACCESS_RECORD", key: "orden_compra", label: "Orden de compra", type: "TEXT", appliesTo: ["SUPPLIER"], validation: { maxLength: 20, pattern: "^OC-\\d{4,8}$" }, help: "Formato OC-123456" },
  });
  await prisma.customFieldBinding.create({ data: { definitionId: po.id, level: "ORGANIZATION", targetId: "org_default", state: "ACTIVE", required: true, sortOrder: 10 } });
  await prisma.configChange.create({ data: { entityType: "CustomFieldBinding", entityId: "ACCESS_RECORD.orden_compra|ORGANIZATION|org_default", action: "SET", after: { state: "ACTIVE", required: true }, reason: "Proveedores capturan su orden de compra" } });
}

/**
 * Patio pensión de demostración (docs/PATIO_PENSION.md, D-064) en Mexicali: caseta propia con sus
 * oficiales, módulos encendidos solo ahí, usuario de Embarques y unidades esperando. Va al final y con
 * datos fijos para no alterar la secuencia del generador del resto de la demo.
 */
async function seedPensionYard(sites: { id: string; code: string; docks: string[] }[], roleIds: Record<string, string>, passwordHash: string) {
  console.log("Patio pensión y llamadas a andén (Mexicali)…");
  const mxl = sites.find((s) => s.code === "MXL")!;
  const cpId = "cp_mxl_c4";
  await prisma.checkpoint.create({ data: { id: cpId, siteId: mxl.id, code: "C4", name: "Caseta 4 · Patio pensión", direction: "MIXED", modality: "HEAVY_CARGO" } });
  await prisma.device.create({ data: { checkpointId: cpId, type: "TABLET", name: "Tablet MXL-C4", identifier: "TAB-MXL-C4-PENSION" } });

  // Oficiales del patio pensión (PIN de demo) y usuario de Embarques
  const guards: string[] = [];
  const guardNames = ["Rogelio Ibarra Soto", "Martha Quintero Lugo", "Saúl Castañeda Ríos"];
  for (const [i, name] of guardNames.entries()) {
    const username = `guardia.mxl${10 + i}`;
    const id = `usr_${username.replace(/[^a-z0-9]/g, "_")}`;
    await prisma.user.create({ data: { id, username, name, email: `${username}@demo-logistica.example.mx`, passwordHash, roleId: roleIds.GUARD!, passwordChangedAt: NOW } });
    await prisma.userSite.create({ data: { userId: id, siteId: mxl.id } });
    await prisma.userCheckpoint.create({ data: { userId: id, checkpointId: cpId } });
    await prisma.user.update({ where: { id }, data: { pinHash: await hashPin(id, DEMO_GUARD_PIN), pinSetAt: NOW } });
    guards.push(id);
  }
  const shippingId = "usr_embarques_mxl";
  await prisma.user.create({
    data: {
      id: shippingId,
      username: "embarques.mxl",
      name: "Coordinación de Embarques Mexicali",
      email: "embarques.mxl@demo-logistica.example.mx",
      passwordHash,
      roleId: roleIds.SHIPPING!,
      passwordChangedAt: NOW,
      ...(mfaRequiredForRole("SHIPPING") ? { totpEnabled: true, totpSecret: encrypt(DEMO_TOTP_SECRET) } : {}),
    },
  });
  await prisma.userSite.create({ data: { userId: shippingId, siteId: mxl.id } });

  // Módulos: nacen apagados (D-064). En la demo se encienden solo en Mexicali y en su caseta de pensión;
  // la caseta de pensión no hace registros de personas, vehículos ni carga.
  const settings: { moduleKey: string; level: "SITE" | "CHECKPOINT"; targetId: string; state: "ACTIVE" | "INACTIVE"; reason: string }[] = [
    { moduleKey: "dock_calls.view", level: "SITE", targetId: mxl.id, state: "ACTIVE", reason: "Embarques de Mexicali usa el monitor" },
    { moduleKey: "dock_calls.request", level: "SITE", targetId: mxl.id, state: "ACTIVE", reason: "Embarques llama unidades del patio pensión" },
    { moduleKey: "pension.entry", level: "CHECKPOINT", targetId: cpId, state: "ACTIVE", reason: "Caseta del patio pensión" },
    { moduleKey: "pension.calls", level: "CHECKPOINT", targetId: cpId, state: "ACTIVE", reason: "Caseta del patio pensión" },
    { moduleKey: "pension.exit", level: "CHECKPOINT", targetId: cpId, state: "ACTIVE", reason: "Caseta del patio pensión" },
    ...["pedestrian", "light_vehicle", "utility", "cargo", "badges"].map((moduleKey) => ({ moduleKey, level: "CHECKPOINT" as const, targetId: cpId, state: "INACTIVE" as const, reason: "Caseta exclusiva del patio pensión" })),
  ];
  for (const st of settings) {
    await prisma.moduleSetting.create({ data: { ...st, siteId: mxl.id, schedule: Prisma.JsonNull } });
    await prisma.configChange.create({ data: { entityType: "ModuleSetting", entityId: `${st.moduleKey}|${st.level}|${st.targetId}`, action: "SET", after: { state: st.state }, reason: st.reason, siteId: mxl.id } });
  }
  await prisma.configVersion.update({ where: { id: 1 }, data: { version: { increment: 1 } } });

  // Unidades esperando (datos ficticios). Operadores tomados de los choferes del catálogo.
  const drivers = await prisma.driverProfile.findMany({ include: { person: true }, orderBy: { personId: "asc" }, take: 6 });
  const carriers = await prisma.company.findMany({ where: { type: "CARRIER", deletedAt: null }, orderBy: { id: "asc" }, take: 4 });
  const H = 3_600_000;
  type Unit = { kind: "UNIT_WITH_DRIVER" | "TRAILER_ONLY"; plate?: string; economic?: string; trailer: string; trailerPlate: string; loaded: boolean; movement: string; operation: string; shipment?: string; hoursAgo: number; location: string; seals: string[] };
  const units: Unit[] = [
    { kind: "UNIT_WITH_DRIVER", plate: "PEN-41-AK", economic: "T-4108", trailer: "C-53021", trailerPlate: "93-UJ-4K", loaded: true, movement: "mt_unload", operation: "ot_export", shipment: "EMB-MXL-90311", hoursAgo: 3.5, location: "Fila A · 3", seals: ["MX4471203", "MX4471204"] },
    { kind: "UNIT_WITH_DRIVER", plate: "PEN-52-BR", economic: "T-2290", trailer: "C-48812", trailerPlate: "71-UL-8R", loaded: false, movement: "mt_load", operation: "ot_domestic", shipment: "EMB-MXL-90318", hoursAgo: 2, location: "Fila A · 5", seals: [] },
    { kind: "UNIT_WITH_DRIVER", plate: "PEN-63-CT", economic: "T-7735", trailer: "C-60177", trailerPlate: "88-UM-2T", loaded: true, movement: "mt_unload", operation: "ot_domestic", hoursAgo: 1.2, location: "Fila B · 1", seals: ["NL900155"] },
    { kind: "TRAILER_ONLY", trailer: "C-39940", trailerPlate: "64-UN-7W", loaded: true, movement: "mt_unload", operation: "ot_export", shipment: "EMB-MXL-90322", hoursAgo: 6, location: "Cajón 12", seals: ["MX4470988", "MX4470989"] },
    { kind: "UNIT_WITH_DRIVER", plate: "PEN-74-DV", economic: "T-1184", trailer: "C-51403", trailerPlate: "59-UP-3X", loaded: true, movement: "mt_unload", operation: "ot_export", shipment: "EMB-MXL-90325", hoursAgo: 0.6, location: "Fila B · 4", seals: ["MX4472150"] },
  ];
  const stayIds: string[] = [];
  for (const [i, u] of units.entries()) {
    const d = u.kind === "UNIT_WITH_DRIVER" ? drivers[i % drivers.length] : undefined;
    const carrier = carriers[i % carriers.length];
    const id = `pen_mxl_${i + 1}`;
    stayIds.push(id);
    const arrivedAt = new Date(NOW.getTime() - u.hoursAgo * H);
    await prisma.pensionStay.create({
      data: {
        id,
        clientId: `seed-pension-${i + 1}`,
        siteId: mxl.id,
        kind: u.kind,
        driverPersonId: d?.personId ?? null,
        driverName: d?.person.fullName ?? null,
        licenseNumber: d?.licenseNumber ?? null,
        licenseExpiresAt: d?.licenseExpiresAt ?? null,
        carrierCompanyId: carrier?.id ?? null,
        carrierSnapshot: carrier ? (carrier.tradeName ?? carrier.legalName) : "Transportes del Desierto",
        // Placas normalizadas, como las guarda la caseta (sin guiones ni espacios)
        tractorPlate: u.plate ? u.plate.replace(/[^A-Z0-9]/g, "") : null,
        tractorEconomic: u.economic ?? null,
        trailerEconomic: u.trailer,
        trailerPlate: u.trailerPlate ? u.trailerPlate.replace(/[^A-Z0-9]/g, "") : null,
        trailerType: "DRY_VAN",
        movementTypeId: u.movement,
        operationTypeId: u.operation,
        shipmentCode: u.shipment ?? null,
        loaded: u.loaded,
        location: u.location,
        arrivedAt,
        arrivalCheckpointId: cpId,
        arrivalUserId: guards[i % guards.length]!,
      },
    });
    for (const n of u.seals) {
      await prisma.pensionSeal.create({ data: { siteId: mxl.id, pensionStayId: id, number: n, type: "BOLT", position: "Puerta trasera", recordedById: guards[i % guards.length]!, recordedAt: arrivedAt } });
    }
  }
  // Una llamada urgente pendiente para que la demo muestre el flujo
  await prisma.dockCall.create({
    data: { siteId: mxl.id, pensionStayId: stayIds[0]!, dockId: mxl.docks[2]!, priority: "URGENT", note: "Cliente esperando: descargar primero", status: "PENDING", requestedAt: new Date(NOW.getTime() - 4 * 60_000), requestedById: shippingId },
  });
  await prisma.pensionStay.update({ where: { id: stayIds[0]! }, data: { status: "CALLED" } });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

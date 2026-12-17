/**
 * Arranque de una instalación de PRODUCCIÓN (sin datos de demo) — D-054.
 *
 * Idempotente: crea lo que falte y no toca lo existente.
 *  - organización, permisos y roles del sistema (a roles existentes no les quita ni agrega permisos,
 *    salvo al Superadministrador, que siempre recibe los permisos nuevos);
 *  - catálogos que el código necesita (tipos de movimiento y de operación) y catálogos base
 *    (tipos de identificación, motivos de visita, límites de sobreestancia);
 *  - el primer superadministrador, solo si no existe ninguno activo.
 *
 * Uso: ADMIN_USERNAME=admin ADMIN_EMAIL=admin@empresa.mx ADMIN_PASSWORD='…' npm run db:bootstrap
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { PERMISSIONS, ALL_PERMISSION_KEYS } from "../src/lib/rbac/permissions";
import { DEFAULT_ROLES } from "../src/lib/rbac/roles";
import { hashPassword } from "../src/lib/auth/password";
import { checkNewPassword } from "../src/lib/auth/password-policy";
import { computeAuditHash } from "../src/lib/audit-core";
import { ID_TYPES, VISIT_REASONS } from "./seed/data";
import { encryptExistingFields } from "../src/lib/security/field-migration";
import { pgAdapter } from "../src/lib/prisma-adapter";
import { syncModules, syncSystemCatalogs, syncSystemTemplates } from "../src/lib/modules/sync";

const prisma = new PrismaClient({ adapter: pgAdapter() });

const MOVEMENT_TYPES = [
  ["mt_load", "LOAD", "Carga"],
  ["mt_unload", "UNLOAD", "Descarga"],
  ["mt_empty", "EMPTY", "Vacío"],
  ["mt_swap", "TRAILER_SWAP", "Cambio de remolque"],
  ["mt_yard", "YARD_MOVE", "Maniobra en patio"],
] as const;
const OPERATION_TYPES = [
  ["ot_export", "EXPORT", "Exportación"],
  ["ot_domestic", "DOMESTIC", "Nacional"],
  ["ot_import", "IMPORT", "Importación"],
  ["ot_transit", "TRANSIT", "Tránsito"],
] as const;

async function main() {
  const created: string[] = [];

  if (!(await prisma.organization.findUnique({ where: { id: "org_default" } }))) {
    await prisma.organization.create({ data: { id: "org_default", name: process.env.ORG_NAME?.trim() || "Mi organización" } });
    created.push("organización");
  }

  for (const [key, p] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { key },
      create: { id: `perm_${key}`, key, group: p.group, description: p.description },
      update: { group: p.group, description: p.description },
    });
  }
  // Registro de módulos y acciones (D-057): idempotente; retira lo que ya no está en el código
  const mods = await syncModules(prisma);
  await syncSystemTemplates(prisma);
  await syncSystemCatalogs(prisma);
  if (mods.retired) created.push(`${mods.retired} módulo(s) retirados`);
  await prisma.configVersion.upsert({ where: { id: 1 }, create: { id: 1, version: 0 }, update: {} });

  const perms = new Map((await prisma.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id]));

  for (const r of DEFAULT_ROLES) {
    const existing = await prisma.role.findUnique({ where: { key: r.key }, include: { permissions: true } });
    if (!existing) {
      await prisma.role.create({
        data: {
          id: `role_${r.key.toLowerCase()}`,
          key: r.key,
          name: r.name,
          description: r.description,
          system: true,
          idleTimeoutMinutes: r.idleTimeoutMinutes,
          permissions: { create: r.permissions.map((k) => ({ permissionId: perms.get(k)! })) },
        },
      });
      created.push(`rol ${r.name}`);
    } else if (r.key === "SUPERADMIN") {
      const have = new Set(existing.permissions.map((p) => p.permissionId));
      const missing = ALL_PERMISSION_KEYS.map((k) => perms.get(k)!).filter((id) => !have.has(id));
      if (missing.length) {
        await prisma.rolePermission.createMany({ data: missing.map((permissionId) => ({ roleId: existing.id, permissionId })) });
        created.push(`${missing.length} permiso(s) nuevos al Superadministrador`);
      }
    }
  }

  const before = await prisma.movementType.count();
  for (const [id, code, name] of MOVEMENT_TYPES) {
    await prisma.movementType.upsert({ where: { code }, create: { id, code, name, behavior: code }, update: {} });
  }
  for (const [id, code, name] of OPERATION_TYPES) {
    await prisma.operationType.upsert({ where: { code }, create: { id, code, name, active: code === "EXPORT" || code === "DOMESTIC" }, update: {} });
  }
  if ((await prisma.identificationType.count()) === 0) {
    await prisma.identificationType.createMany({ data: ID_TYPES.map(([code, name]) => ({ id: `idt_${code}`, code, name })) });
    created.push("tipos de identificación");
  }
  if ((await prisma.visitReason.count()) === 0) {
    await prisma.visitReason.createMany({ data: VISIT_REASONS.map((name, i) => ({ id: `vr_${i}`, name })) });
    created.push("motivos de visita");
  }
  if ((await prisma.overstayRule.count()) === 0) {
    await prisma.overstayRule.createMany({
      data: [
        { personType: "VISITOR", warnMinutes: 180, limitMinutes: 240 },
        { personType: "SUPPLIER", warnMinutes: 120, limitMinutes: 180 },
        { personType: "CONTRACTOR", warnMinutes: 600, limitMinutes: 720 },
        { personType: "DRIVER", warnMinutes: 240, limitMinutes: 360 },
        { personType: "EMPLOYEE", warnMinutes: 660, limitMinutes: 840 },
        { vehicleCategory: "TRACTOR", warnMinutes: 300, limitMinutes: 480 },
      ],
    });
    created.push("límites de sobreestancia");
  }
  if (before === 0) created.push("tipos de movimiento y operación");

  const superRole = await prisma.role.findUniqueOrThrow({ where: { key: "SUPERADMIN" } });
  const hasAdmin = await prisma.user.count({ where: { roleId: superRole.id, active: true, deletedAt: null } });
  if (!hasAdmin) {
    const username = process.env.ADMIN_USERNAME?.trim();
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD ?? "";
    if (!username || !email || !password) {
      throw new Error("No hay superadministrador. Define ADMIN_USERNAME, ADMIN_EMAIL y ADMIN_PASSWORD y vuelve a correr.");
    }
    const issue = await checkNewPassword(password, { username, email, name: process.env.ADMIN_NAME });
    if (issue) throw new Error(`ADMIN_PASSWORD no cumple la política: ${issue}`);
    const user = await prisma.user.create({
      data: {
        username,
        email,
        name: process.env.ADMIN_NAME?.trim() || "Superadministrador",
        passwordHash: await hashPassword(password),
        roleId: superRole.id,
        passwordChangedAt: new Date(),
      },
    });
    // Primera entrada de auditoría encadenada a la última existente
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(72310001)`;
      const last = await tx.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
      const row = {
        at: new Date(),
        userId: null,
        action: "CREATE" as const,
        entityType: "User",
        entityId: user.id,
        before: null,
        after: { username, role: "SUPERADMIN", via: "db:bootstrap" },
        ip: null,
        userAgent: null,
        deviceId: null,
        prevHash: last?.hash ?? null,
      };
      await tx.auditLog.create({ data: { ...row, before: Prisma.JsonNull, hash: computeAuditHash(row) } });
    });
    created.push(`superadministrador «${username}»`);
  }

  // Actualizaciones: cifra los campos sensibles que sigan en texto plano (SEC-013, idempotente)
  const enc = Object.values(await encryptExistingFields(prisma)).reduce((a, b) => a + b, 0);
  if (enc) created.push(`${enc} campos sensibles cifrados`);

  console.log(created.length ? `Listo. Creado: ${created.join(", ")}.` : "Listo. No había nada que crear.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

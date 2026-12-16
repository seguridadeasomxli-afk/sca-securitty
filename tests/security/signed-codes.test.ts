import "./helpers";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";

/** SEC-023 / SEC-024: QR de cita y gafete firmados, verificados en línea; GCM con etiqueta completa. */
const current: { user: CurrentUser | null } = { user: null };
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return { ForbiddenError, requirePermission: async () => current.user, getCurrentUser: async () => current.user, getSessionUser: async () => current.user };
});
vi.mock("@/lib/auth/reauth", () => ({ requireRecentAuth: async () => undefined }));

import { reissueBadgeAction } from "@/app/(app)/gafetes/actions";
import { FORGED_THRESHOLD, resolveEmployeeCode } from "@/lib/access/badges";
import { resolveScan } from "@/lib/access/queries";
import { prisma } from "@/lib/db";
import { clearOnce, rateLimitReset } from "@/lib/rate-limit";
import { badgeQr, signedVisitQr, visitQrSignature } from "@/lib/security/signed-codes";
import { loadUser } from "./helpers";

let admin: CurrentUser;
let siteId: string;
let otherSiteId: string;
let visitId: string;
let legacyId: string;
let emp: { id: string; employeeNumber: string; badgeCode: string; badgeVersion: number };

const resetForged = async () => {
  await Promise.all([rateLimitReset(`forged:${siteId}`), clearOnce(`forged-alert:${siteId}`)]);
  await prisma.securityAlert.updateMany({ where: { dedupeKey: `forged:${siteId}`, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
};

async function makeVisit(qrSigned: boolean) {
  const host = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } });
  return prisma.visit.create({
    data: {
      siteId,
      hostEmployeeId: host.id,
      createdById: admin.id,
      visitorName: "Visitante Prueba Firma",
      scheduledStart: new Date(Date.now() - 600_000),
      scheduledEnd: new Date(Date.now() + 3_600_000),
      qrToken: randomBytes(16).toString("hex"),
      qrSigned,
    },
  });
}

beforeAll(async () => {
  admin = await loadUser("superadmin");
  current.user = admin;
  siteId = (await prisma.site.findUniqueOrThrow({ where: { code: "MXL" } })).id;
  otherSiteId = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  visitId = (await makeVisit(true)).id;
  legacyId = (await makeVisit(false)).id;
  emp = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null }, select: { id: true, employeeNumber: true, badgeCode: true, badgeVersion: true }, orderBy: { employeeNumber: "desc" } });
  await resetForged();
});

afterAll(async () => {
  await prisma.visit.updateMany({ where: { id: { in: [visitId, legacyId] } }, data: { status: "CANCELLED" } });
  delete process.env.SCA_BADGE_REQUIRE_SIGNED;
  await resetForged();
});

describe("QR de cita firmado (SEC-023)", () => {
  it("el QR firmado se acepta", async () => {
    const v = await prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    expect((await resolveScan(siteId, signedVisitQr(v))).kind).toBe("visit");
  });

  it("ataque: el token sin firma (leído de la BD o del correo) no basta", async () => {
    const v = await prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    expect(await resolveScan(siteId, `SCA-VISITA:${v.qrToken}`)).toMatchObject({ kind: "none" });
    expect(await resolveScan(siteId, v.qrToken)).toMatchObject({ kind: "none" });
  });

  it("ataque: firma de otra cita, otro sitio o con horario alterado se rechaza", async () => {
    const v = await prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    const otherSite = visitQrSignature({ ...v, siteId: otherSiteId });
    const longer = visitQrSignature({ ...v, scheduledEnd: new Date(v.scheduledEnd.getTime() + 86_400_000) });
    for (const sig of [otherSite, longer, "A".repeat(22)]) {
      expect(await resolveScan(siteId, `SCA-VISITA:${v.qrToken}.${sig}`)).toMatchObject({ kind: "none", message: "Código QR de cita no válido." });
    }
  });

  it("varios QR falsos en el sitio generan alerta FORGED_CODE", async () => {
    expect(await prisma.securityAlert.findFirst({ where: { type: "FORGED_CODE", dedupeKey: `forged:${siteId}`, acknowledgedAt: null } })).not.toBeNull();
    await resetForged();
  });

  it("citas anteriores a la firma siguen funcionando con su QR original", async () => {
    const v = await prisma.visit.findUniqueOrThrow({ where: { id: legacyId } });
    expect((await resolveScan(siteId, `SCA-VISITA:${v.qrToken}`)).kind).toBe("visit");
  });
});

describe("gafete firmado y verificable en línea (SEC-023)", () => {
  it("el gafete vigente identifica al empleado", async () => {
    expect(await resolveEmployeeCode(badgeQr(emp.id, emp.badgeVersion), siteId)).toEqual({ employeeId: emp.id });
    expect(await resolveScan(siteId, badgeQr(emp.id, emp.badgeVersion))).toMatchObject({ kind: "employee", employeeId: emp.id });
  });

  it("ataque: gafete fabricado (firma o versión alterada, otro empleado) se rechaza", async () => {
    const good = badgeQr(emp.id, emp.badgeVersion);
    const bumped = good.replace(`.${emp.badgeVersion}.`, `.${emp.badgeVersion + 5}.`);
    const other = await prisma.employee.findFirstOrThrow({ where: { id: { not: emp.id }, deletedAt: null } });
    const swapped = good.replace(emp.id, other.id);
    for (const code of [bumped, swapped, `${good.slice(0, -2)}AA`, "SCA-GAFETE:basura"]) {
      expect(await resolveEmployeeCode(code, siteId)).toMatchObject({ error: expect.stringContaining("no válido") });
    }
    await resetForged();
  });

  it("ataque: al reemitir, el gafete anterior deja de valer en caseta y se audita", async () => {
    const before = await prisma.employee.findUniqueOrThrow({ where: { id: emp.id } });
    const old = badgeQr(emp.id, before.badgeVersion);
    await expect(reissueBadgeAction(emp.id)).rejects.toThrow(/NEXT_REDIRECT/);
    const after = await prisma.employee.findUniqueOrThrow({ where: { id: emp.id } });
    expect(after.badgeVersion).toBe(before.badgeVersion + 1);
    expect(await resolveEmployeeCode(old, siteId)).toMatchObject({ error: expect.stringContaining("reemplazado") });
    expect(await resolveEmployeeCode(badgeQr(emp.id, after.badgeVersion), siteId)).toEqual({ employeeId: emp.id });
    expect(await prisma.auditLog.count({ where: { action: "BADGE_REISSUE", entityId: emp.id, userId: admin.id } })).toBeGreaterThan(0);
    await resetForged();
  });

  it("con SCA_BADGE_REQUIRE_SIGNED el código impreso sin firma se rechaza; el número tecleado sigue valiendo", async () => {
    expect(await resolveEmployeeCode(emp.badgeCode, siteId)).toEqual({ employeeId: emp.id });
    process.env.SCA_BADGE_REQUIRE_SIGNED = "true";
    try {
      expect(await resolveEmployeeCode(emp.badgeCode, siteId)).toMatchObject({ error: expect.stringContaining("sin firma") });
      expect(await resolveEmployeeCode(emp.employeeNumber, siteId)).toEqual({ employeeId: emp.id });
    } finally {
      delete process.env.SCA_BADGE_REQUIRE_SIGNED;
    }
  });

  it(`el umbral de alerta es bajo (${FORGED_THRESHOLD} en 10 min)`, () => expect(FORGED_THRESHOLD).toBeLessThanOrEqual(5));
});

describe("AES-GCM con etiqueta completa (SEC-024)", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mjs|js)$/.test(f) ? [p] : [];
    });

  it("todo createCipheriv/createDecipheriv GCM del código fija authTagLength: 16", () => {
    const offenders: string[] = [];
    for (const f of [...files("src"), ...files("scripts"), ...files("prisma")]) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/create(?:De)?cipheriv\(\s*["']aes-\d+-gcm["'][^;]*/g)) {
        if (!/authTagLength:\s*16/.test(m[0])) offenders.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

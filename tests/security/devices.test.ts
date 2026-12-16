import "./helpers";
import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/load-user";

/** Sesión simulada para probar /api/caseta/sync sin Auth.js. */
const current = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return { ForbiddenError, getCurrentUser: async () => current.user, requirePermission: async () => current.user, getSessionUser: async () => current.user };
});

import { NextRequest } from "next/server";
import { authenticateCredentials, LoginError } from "@/lib/auth/login";
import {
  capturedDuringOutage,
  markDeviceSeen,
  offlineQueueKey,
  OUTAGE_GAP_MS,
  PIN_MAX_FAILURES,
  pinProblem,
  verifyDeviceProof,
  verifySignedRequest,
  activeDevice,
} from "@/lib/auth/devices";
import { revokeDeviceSessions, validateSession } from "@/lib/auth/sessions";
import { prisma } from "@/lib/db";
import { clearFailures, recordFailure } from "@/lib/rate-limit";
import { LOGIN_RULES } from "@/lib/auth/throttle";
import { POST as syncPOST } from "@/app/api/caseta/sync/route";
import { DEMO_GUARD_PIN } from "../../prisma/seed/demo-credentials";
import { loadUser } from "./helpers";
import { SoftDevice } from "./soft-device";

/** SEC-005 / SEC-022 (D-S01, D-S03, D-S15): tabletas registradas, PIN y sincronización firmada. */
const GUARD = "guardia.mxl1";
const PASSWORD = "Demo2026!";
const ip = `198.51.100.${randomInt(1, 254)}`; // TEST-NET-2
const headers = () => new Headers({ "x-forwarded-for": ip, "user-agent": "vitest-devices" });

let guardId = "";
let mxlCheckpoint = "";
let tijCheckpoint = "";
let supervisorId = "";
let tablet: SoftDevice;
const created: string[] = [];

async function login(fields: Record<string, string>, username = GUARD): Promise<string> {
  try {
    const r = await authenticateCredentials({ username, ...fields }, headers());
    return `ok:${r.deviceId ?? "-"}`;
  } catch (err) {
    if (err instanceof LoginError) return err.code;
    throw err;
  }
}

async function newTablet(cp = mxlCheckpoint): Promise<SoftDevice> {
  const d = await new SoftDevice().enroll(cp, supervisorId);
  created.push(d.id);
  return d;
}

async function resetCounters() {
  await Promise.all([clearFailures(`login:pair:${ip}:${GUARD}`), clearFailures(`login:user:${GUARD}`), clearFailures(`login:ip:${ip}`)]);
  await prisma.user.update({ where: { id: guardId }, data: { pinFailedCount: 0, lockedUntil: null, failedLoginCount: 0 } });
}

beforeAll(async () => {
  const g = await prisma.user.findUniqueOrThrow({ where: { username: GUARD }, include: { checkpoints: true } });
  guardId = g.id;
  mxlCheckpoint = g.checkpoints[0]!.checkpointId;
  tijCheckpoint = (await prisma.checkpoint.findFirstOrThrow({ where: { site: { code: "TIJ" } } })).id;
  supervisorId = (await prisma.user.findUniqueOrThrow({ where: { username: "supervisor.mxl" } })).id;
  tablet = await newTablet();
  await resetCounters();
});

afterAll(async () => {
  await resetCounters();
  await prisma.userSession.deleteMany({ where: { userId: guardId } });
  await prisma.device.deleteMany({ where: { id: { in: created } } });
});

describe("inicio de sesión de oficiales (SEC-005, D-S01)", () => {
  it("ataque: contraseña robada usada fuera de una tableta registrada → rechazada", async () => {
    expect(await login({ password: PASSWORD })).toBe("device_required");
    await resetCounters();
  });

  it("tableta registrada + PIN abre sesión ligada a la tableta", async () => {
    expect(await login({ password: DEMO_GUARD_PIN, ...(await tablet.loginProof()) })).toBe(`ok:${tablet.id}`);
    const s = await prisma.userSession.findFirstOrThrow({ where: { userId: guardId }, orderBy: { createdAt: "desc" } });
    expect(s.deviceId).toBe(tablet.id);
    expect(s.mfaMethod).toBe("device-pin");
  });

  it("tableta registrada + contraseña también sirve", async () => {
    expect(await login({ password: PASSWORD, ...(await tablet.loginProof()) })).toBe(`ok:${tablet.id}`);
  });

  it("ataque: el PIN sin tableta no sirve (se trata como contraseña)", async () => {
    expect(await login({ password: DEMO_GUARD_PIN })).toBe("invalid");
    await resetCounters();
  });

  it("ataque: copiar el id de la tableta y firmar con otra llave → rechazado", async () => {
    const attacker = new SoftDevice();
    const proof = await attacker.loginProof(tablet.id);
    expect(await login({ password: DEMO_GUARD_PIN, ...proof })).not.toMatch(/^ok/);
    await resetCounters();
  });

  it("ataque: repetir una prueba ya usada (reto de un solo uso) → rechazada", async () => {
    const proof = await tablet.loginProof();
    expect(await login({ password: DEMO_GUARD_PIN, ...proof })).toMatch(/^ok/);
    expect(await login({ password: DEMO_GUARD_PIN, ...proof })).not.toMatch(/^ok/);
    expect(await verifyDeviceProof(proof)).toBeNull();
    await resetCounters();
  });

  it("ataque: tableta de otro sitio → el oficial no entra", async () => {
    const tij = await newTablet(tijCheckpoint);
    expect(await login({ password: PASSWORD, ...(await tij.loginProof()) })).toBe("device_required");
    await resetCounters();
  });

  it("revocar la tableta cierra sus sesiones y bloquea nuevos inicios", async () => {
    const t = await newTablet();
    const r = await authenticateCredentials({ username: GUARD, password: DEMO_GUARD_PIN, ...(await t.loginProof()) }, headers());
    expect(await validateSession(r.sid, guardId)).toBe(true);
    await prisma.device.update({ where: { id: t.id }, data: { revokedAt: new Date(), revokedReason: "prueba" } });
    expect(await revokeDeviceSessions(t.id)).toBe(1);
    expect(await validateSession(r.sid, guardId)).toBe(false);
    expect(await activeDevice(t.id)).toBeNull();
    // Con tableta revocada el PIN ya no es aceptable y la contraseña exige tableta
    expect(await login({ password: DEMO_GUARD_PIN, ...(await t.loginProof()) })).toBe("invalid");
    expect(await login({ password: PASSWORD, ...(await t.loginProof()) })).toBe("device_required");
    await resetCounters();
  });

  it(`ataque: fuerza bruta del PIN → se bloquea a los ${PIN_MAX_FAILURES} intentos aunque luego acierte`, async () => {
    const t0 = new Date();
    for (let i = 0; i < PIN_MAX_FAILURES; i++) {
      const wrong = String(100000 + randomInt(0, 899999));
      if (wrong === DEMO_GUARD_PIN) continue;
      await clearFailures(`login:pair:${ip}:${GUARD}`); // aísla el contador del PIN del de usuario+IP
      expect(await login({ password: wrong, ...(await tablet.loginProof()) })).toBe("invalid");
    }
    await clearFailures(`login:pair:${ip}:${GUARD}`);
    expect(await login({ password: DEMO_GUARD_PIN, ...(await tablet.loginProof()) })).toBe("invalid");
    expect(await prisma.securityAlert.count({ where: { type: "ACCOUNT_LOCKED", createdAt: { gte: t0 }, dedupeKey: `pin:${GUARD}` } })).toBe(1);
    // La contraseña en la tableta sigue funcionando para que el oficial defina un PIN nuevo
    await clearFailures(`login:pair:${ip}:${GUARD}`);
    expect(await login({ password: PASSWORD, ...(await tablet.loginProof()) })).toMatch(/^ok/);
    await prisma.securityAlert.updateMany({ where: { dedupeKey: `pin:${GUARD}`, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
    await resetCounters();
  });

  it("ataque: bloquear al oficial desde fuera (contador por usuario lleno) no impide entrar en su tableta (D-S12)", async () => {
    for (let i = 0; i < LOGIN_RULES.user.threshold + 3; i++) await recordFailure(`login:user:${GUARD}`, LOGIN_RULES.user.windowSeconds);
    expect(await login({ password: PASSWORD })).not.toMatch(/^ok/); // fuera de la tableta: bloqueado
    expect(await login({ password: DEMO_GUARD_PIN, ...(await tablet.loginProof()) })).toBe(`ok:${tablet.id}`);
    await resetCounters();
  });

  it("PIN triviales rechazados", () => {
    for (const p of ["111111", "123456", "654321", "121212", "123123", "12345", "abcdef"]) expect(pinProblem(p)).not.toBeNull();
    expect(pinProblem("582047")).toBeNull();
  });
});

describe("cola cifrada y sincronización firmada (SEC-022, D-S03)", () => {
  const body = (capturedAt: Date, code: string, userId = guardId) =>
    JSON.stringify({ kind: "employeeEntry", userId, capturedAt: capturedAt.toISOString(), payload: { clientId: randomUUID(), checkpointId: mxlCheckpoint, code } });

  async function sync(raw: string, h: Record<string, string>) {
    const req = new NextRequest("http://localhost:3000/api/caseta/sync", {
      method: "POST",
      body: raw,
      headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", ...h },
    });
    const res = await syncPOST(req);
    return { status: res.status, body: (await res.json()) as { status: string; error?: string } };
  }

  async function freeEmployee(): Promise<string> {
    const cp = await prisma.checkpoint.findUniqueOrThrow({ where: { id: mxlCheckpoint } });
    const e = await prisma.employee.findFirstOrThrow({ where: { siteId: cp.siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: "OPEN" } } }, skip: randomInt(0, 20) });
    return e.badgeCode;
  }

  beforeAll(async () => {
    current.user = { ...(await loadUser(GUARD)), deviceId: tablet.id };
  });

  it("la llave de la cola es distinta por usuario y por tableta, y estable", () => {
    const a = offlineQueueKey(guardId, tablet.id);
    expect(a).toHaveLength(32);
    expect(offlineQueueKey(guardId, tablet.id).equals(a)).toBe(true);
    expect(offlineQueueKey(guardId, "otra").equals(a)).toBe(false);
    expect(offlineQueueKey("otro", tablet.id).equals(a)).toBe(false);
  });

  it("firma de petición: válida; cuerpo alterado, hora vieja u otra ruta → inválida", async () => {
    const device = (await activeDevice(tablet.id))!;
    const raw = body(new Date(), "X");
    const h = (o: Record<string, string>) => new Headers(o);
    expect(verifySignedRequest(device, h(tablet.signedHeaders(raw)), "POST", "/api/caseta/sync", raw)).toBe(true);
    expect(verifySignedRequest(device, h(tablet.signedHeaders(raw)), "POST", "/api/caseta/sync", raw.replace("employeeEntry", "exit"))).toBe(false);
    expect(verifySignedRequest(device, h(tablet.signedHeaders(raw, { ts: Date.now() - 10 * 60_000 })), "POST", "/api/caseta/sync", raw)).toBe(false);
    expect(verifySignedRequest(device, h(tablet.signedHeaders(raw, { path: "/api/otra" })), "POST", "/api/caseta/sync", raw)).toBe(false);
  });

  it("ataque: sincronizar sin firma o desde una sesión sin tableta → 403", async () => {
    const raw = body(new Date(), await freeEmployee());
    expect((await sync(raw, {})).status).toBe(403);
    const saved = current.user;
    current.user = { ...saved!, deviceId: null };
    expect((await sync(raw, tablet.signedHeaders(raw))).status).toBe(403);
    current.user = saved;
  });

  it("registro en línea firmado con hora actual → se aplica", async () => {
    const raw = body(new Date(), await freeEmployee());
    const r = await sync(raw, tablet.signedHeaders(raw));
    expect(r.body.status).toBe("ok");
  });

  it("ataque: registro retroactivo sin corte de conexión real → rechazado", async () => {
    await prisma.device.update({ where: { id: tablet.id }, data: { lastSeenAt: new Date() } });
    const raw = body(new Date(Date.now() - 60 * 60_000), await freeEmployee());
    const r = await sync(raw, tablet.signedHeaders(raw));
    expect(r.body.status).toBe("conflict");
    expect(r.body.error).toMatch(/corte de conexión/);
  });

  it("ataque: hora de captura en el futuro (reloj adelantado a propósito) → rechazada", async () => {
    const raw = body(new Date(Date.now() + 60 * 60_000), await freeEmployee());
    const r = await sync(raw, tablet.signedHeaders(raw));
    expect(r.body.status).toBe("conflict");
    expect(r.body.error).toMatch(/adelantada/);
  });

  it("ataque: registro a nombre de otro usuario desde la misma tableta → rechazado", async () => {
    const other = await loadUser("guardia.mxl2").catch(() => null);
    const raw = body(new Date(), await freeEmployee(), other?.id ?? "usr_inexistente");
    const r = await sync(raw, tablet.signedHeaders(raw));
    expect(r.status).toBe(409);
    expect(r.body.status).toBe("user");
  });

  it("corte real: se acepta con su hora y si pasa de 15 min genera revisión del supervisor", async () => {
    const t0 = new Date();
    // La tableta perdió la red hace 40 min; al reconectar se registra el corte
    await prisma.device.update({ where: { id: tablet.id }, data: { lastSeenAt: new Date(Date.now() - 40 * 60_000) } });
    const capturedAt = new Date(Date.now() - 25 * 60_000);
    const raw = body(capturedAt, await freeEmployee());
    const r = await sync(raw, tablet.signedHeaders(raw));
    expect(r.body.status).toBe("ok");
    expect(await capturedDuringOutage(tablet.id, capturedAt)).toBe(true);
    expect(await prisma.securityAlert.count({ where: { type: "OFFLINE_SYNC_REVIEW", createdAt: { gte: t0 } } })).toBe(1);
  });

  it("markDeviceSeen solo registra corte si el silencio supera el umbral", async () => {
    const t = await newTablet();
    const now = Date.now();
    await prisma.device.update({ where: { id: t.id }, data: { lastSeenAt: new Date(now - OUTAGE_GAP_MS / 2) } });
    await markDeviceSeen(t.id, now);
    expect(await prisma.deviceOutage.count({ where: { deviceId: t.id } })).toBe(0);
    await prisma.device.update({ where: { id: t.id }, data: { lastSeenAt: new Date(now - 2 * OUTAGE_GAP_MS) } });
    await markDeviceSeen(t.id, now);
    expect(await prisma.deviceOutage.count({ where: { deviceId: t.id } })).toBe(1);
    expect(await capturedDuringOutage(t.id, new Date(now - 3 * 60 * 60_000))).toBe(false);
  });
});

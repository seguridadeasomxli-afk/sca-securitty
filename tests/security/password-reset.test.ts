import "./helpers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authenticateCredentials, LoginError } from "@/lib/auth/login";
import { describeUserAgent, noteLoginDevice } from "@/lib/auth/login-devices";
import { hashPassword } from "@/lib/auth/password";
import { requestPasswordReset, resetPassword, RESET_TTL_MS } from "@/lib/auth/password-reset";
import { createSession, validateSession } from "@/lib/auth/sessions";
import { prisma } from "@/lib/db";
import { clearFailures } from "@/lib/rate-limit";

/** SEC-011 (recuperación de contraseña) y SEC-026 (aviso de equipo nuevo). */
const HOST = "anfitrion.tij"; // sin MFA
const ADMIN = "superadmin"; // con MFA
const NEW_PW = "Frase-Larga-De-Prueba-Caseta-2026";
const ctx = (ip = "192.0.2.150") => ({ ip, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" });
const ips = ["192.0.2.150", "192.0.2.151", "192.0.2.152", "192.0.2.153"];
let hostId = "";
let adminId = "";

async function reset() {
  await Promise.all([
    ...ips.map((ip) => clearFailures(`pwreset:ip:${ip}`)),
    clearFailures(`pwreset:user:${hostId}`),
    clearFailures(`pwreset:user:${adminId}`),
    clearFailures(`login:user:${HOST}`),
    clearFailures(`login:user:${ADMIN}`),
    ...ips.flatMap((ip) => [clearFailures(`login:ip:${ip}`), clearFailures(`login:pair:${ip}:${HOST}`), clearFailures(`login:pair:${ip}:${ADMIN}`)]),
  ]);
}

beforeAll(async () => {
  hostId = (await prisma.user.findUniqueOrThrow({ where: { username: HOST } })).id;
  adminId = (await prisma.user.findUniqueOrThrow({ where: { username: ADMIN } })).id;
  await reset();
});

afterAll(async () => {
  // Las demás pruebas y la demo usan la contraseña de siempre
  const demo = await hashPassword("Demo2026!");
  await prisma.user.updateMany({ where: { id: { in: [hostId, adminId] } }, data: { passwordHash: demo } });
  await prisma.passwordResetToken.deleteMany({ where: { userId: { in: [hostId, adminId] } } });
  await prisma.knownLoginDevice.deleteMany({ where: { userId: hostId } });
  await prisma.userSession.deleteMany({ where: { userId: hostId } });
  await reset();
});

describe("recuperación de contraseña (SEC-011)", () => {
  it("el token solo viaja en el enlace: en la BD queda su HMAC con vigencia de 15 min", async () => {
    const r = await requestPasswordReset(HOST, ctx());
    expect(r.status).toBe("sent");
    const rows = await prisma.passwordResetToken.findMany({ where: { userId: hostId, usedAt: null } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toBe(r.token);
    expect(JSON.stringify(rows)).not.toContain(r.token!);
    expect(Math.abs(rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime() - RESET_TTL_MS)).toBeLessThan(2000);
    await reset();
  });

  it("ataque: enumeración — una cuenta inexistente recibe la misma respuesta y no crea token", async () => {
    const before = await prisma.passwordResetToken.count();
    const r = await requestPasswordReset("no.existe.nadie", ctx("192.0.2.151"));
    expect(r.status).toBe("ignored");
    expect(await prisma.passwordResetToken.count()).toBe(before);
  });

  it("cambia la contraseña, cierra todas las sesiones y el enlace no se reutiliza", async () => {
    const { sid } = await createSession({ userId: hostId, idleMinutes: 30, ip: null, userAgent: null, mfaMethod: "none" });
    const { token } = await requestPasswordReset(HOST, ctx());
    expect(await resetPassword(token!, NEW_PW, ctx())).toEqual({ ok: true });
    expect(await validateSession(sid, hostId)).toBe(false);
    const again = await resetPassword(token!, "Otra-Frase-Distinta-Para-Probar-99", ctx());
    expect(again).toMatchObject({ ok: false, expired: true });
    const login = await authenticateCredentials({ username: HOST, password: NEW_PW }, new Headers({ "x-forwarded-for": "192.0.2.150" }));
    expect(login.id).toBe(hostId);
    expect(await prisma.auditLog.count({ where: { action: "PASSWORD_RESET", entityId: hostId } })).toBeGreaterThan(0);
    await reset();
  });

  it("ataque: enlace vencido (16 min) no sirve", async () => {
    const t0 = Date.now();
    const { token } = await requestPasswordReset(HOST, ctx(), t0);
    expect(await resetPassword(token!, NEW_PW, ctx(), t0 + 16 * 60_000)).toMatchObject({ ok: false, expired: true });
    await reset();
  });

  it("pedir otro enlace invalida el anterior; contraseña débil no consume el enlace", async () => {
    const first = await requestPasswordReset(HOST, ctx());
    const second = await requestPasswordReset(HOST, ctx());
    expect((await resetPassword(first.token!, NEW_PW, ctx())).ok).toBe(false);
    expect(await resetPassword(second.token!, "123456789012", ctx())).toMatchObject({ ok: false });
    expect((await resetPassword(second.token!, "Segunda-Frase-Valida-Para-Caseta", ctx())).ok).toBe(true);
    await reset();
  });

  it("ataque: tokens adivinados o mal formados", async () => {
    expect((await resetPassword("x".repeat(43), NEW_PW, ctx())).ok).toBe(false);
    expect((await resetPassword("../../etc/passwd", NEW_PW, ctx())).ok).toBe(false);
  });

  it("ataque: bombardeo de correos — por cuenta máx. 3 por hora; por IP se frena", async () => {
    const statuses: string[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await requestPasswordReset(HOST, ctx("192.0.2.152"))).status);
    expect(statuses).toEqual(["sent", "sent", "sent", "ignored"]);
    await reset();
    const byIp: string[] = [];
    for (let i = 0; i < 7; i++) byIp.push((await requestPasswordReset(`nadie${i}`, ctx("192.0.2.153"))).status);
    expect(byIp.slice(-1)[0]).toBe("throttled");
    await reset();
  });

  it("ataque: con acceso al correo de un administrador aún se exige su segundo factor", async () => {
    const { token } = await requestPasswordReset(ADMIN, ctx());
    expect((await resetPassword(token!, NEW_PW, ctx())).ok).toBe(true);
    const err = await authenticateCredentials({ username: ADMIN, password: NEW_PW }, new Headers({ "x-forwarded-for": "192.0.2.150" })).catch((e) => e);
    expect(err).toBeInstanceOf(LoginError);
    expect((err as LoginError).code).toBe("mfa_required");
    await reset();
  });
});

describe("aviso de equipo nuevo (SEC-026)", () => {
  const user = () => prisma.user.findUniqueOrThrow({ where: { id: hostId }, select: { id: true, name: true, email: true } });

  it("el primer equipo no avisa; uno distinto sí (auditoría + notificación); el mismo ya no", async () => {
    await prisma.knownLoginDevice.deleteMany({ where: { userId: hostId } });
    const u = await user();
    const a = await noteLoginDevice(u, { cookieHeader: null, ip: "192.0.2.10", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" });
    expect(a).toMatchObject({ isNew: true, notified: false });
    const notesBefore = await prisma.notification.count({ where: { userId: hostId } });
    const b = await noteLoginDevice(u, { cookieHeader: "otra=1", ip: "198.51.100.7", userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130.0" });
    expect(b).toMatchObject({ isNew: true, notified: true });
    expect(await prisma.notification.count({ where: { userId: hostId } })).toBe(notesBefore + 1);
    const again = await noteLoginDevice(u, { cookieHeader: `x=1; sca_kd=${b.cookieValue}`, ip: "198.51.100.7", userAgent: null });
    expect(again).toMatchObject({ isNew: false, notified: false });
    expect(await prisma.auditLog.count({ where: { action: "NEW_DEVICE_LOGIN", entityId: hostId } })).toBeGreaterThanOrEqual(2);
  });

  it("ataque: copiar la cookie de equipo de otra persona no evita el aviso", async () => {
    const other = await prisma.user.findUniqueOrThrow({ where: { username: "anfitrion.mxl" }, select: { id: true, name: true, email: true } });
    const theirs = await noteLoginDevice(other, { cookieHeader: null, ip: null, userAgent: null });
    const u = await user();
    const r = await noteLoginDevice(u, { cookieHeader: `sca_kd=${theirs.cookieValue}`, ip: null, userAgent: null });
    expect(r.isNew).toBe(true);
    await prisma.knownLoginDevice.deleteMany({ where: { userId: other.id } });
  });

  it("describe el navegador sin detalles", () => {
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36")).toBe("Chrome en Windows");
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari en iOS");
    expect(describeUserAgent(null)).toBe("un navegador desconocido");
  });
});

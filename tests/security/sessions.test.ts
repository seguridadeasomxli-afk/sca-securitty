import "./helpers";
import { afterAll, describe, expect, it, vi } from "vitest";
import { authenticateCredentials, LoginError } from "@/lib/auth/login";
import { ForbiddenError } from "@/lib/auth/errors";
import { ABSOLUTE_SESSION_MS, revokeSession, revokeUserSessions, validateSession } from "@/lib/auth/sessions";
import { prisma } from "@/lib/db";
import { clearFailures } from "@/lib/rate-limit";
import { adminUserAction, saveUser } from "@/lib/users/service";
import { loadUser } from "./helpers";

/** SEC-006 / SEC-015: sesiones revocables del lado del servidor. */
const USER = "anfitrion.tij"; // rol HOST: sin MFA, para iniciar sesión solo con contraseña
const ip = "192.0.2.77"; // TEST-NET-1
const headers = () => new Headers({ "x-forwarded-for": ip, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" });

async function login(): Promise<{ id: string; sid: string }> {
  const r = await authenticateCredentials({ username: USER, password: "Demo2026!" }, headers());
  return { id: r.id, sid: r.sid };
}

afterAll(async () => {
  const u = await prisma.user.findUniqueOrThrow({ where: { username: USER } });
  await prisma.userSession.deleteMany({ where: { userId: u.id } });
  await Promise.all([clearFailures(`login:pair:${ip}:${USER}`), clearFailures(`login:user:${USER}`), clearFailures(`login:ip:${ip}`)]);
});

describe("sesiones del servidor (SEC-006)", () => {
  it("cada inicio de sesión crea un id nuevo con expiración absoluta de 12 h", async () => {
    const a = await login();
    const b = await login();
    expect(a.sid).not.toBe(b.sid);
    expect(a.sid.length).toBeGreaterThanOrEqual(43);
    const row = await prisma.userSession.findUniqueOrThrow({ where: { id: a.sid } });
    expect(Math.abs(row.expiresAt.getTime() - row.createdAt.getTime() - ABSOLUTE_SESSION_MS)).toBeLessThan(2000);
    expect(row.ip).toBe(ip);
    expect(row.mfaMethod).toBe("none");
  });

  it("un token robado deja de servir al cerrar sesión", async () => {
    const { id, sid } = await login();
    expect(await validateSession(sid, id)).toBe(true);
    await revokeSession(sid, "logout");
    expect(await validateSession(sid, id)).toBe(false);
  });

  it("el id de sesión de un usuario no sirve con el id de otro", async () => {
    const { sid } = await login();
    const other = await prisma.user.findUniqueOrThrow({ where: { username: "superadmin" } });
    expect(await validateSession(sid, other.id)).toBe(false);
    expect(await validateSession(undefined, other.id)).toBe(false);
  });

  it("expiración absoluta: no se renueva con el uso", async () => {
    const { id, sid } = await login();
    await prisma.userSession.update({ where: { id: sid }, data: { expiresAt: new Date(Date.now() - 1000), lastSeenAt: new Date() } });
    expect(await validateSession(sid, id)).toBe(false);
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: sid } })).revokedReason).toBe("expired");
  });

  it("inactividad: se revoca en el servidor aunque el navegador no avise", async () => {
    const { id, sid } = await login();
    const row = await prisma.userSession.findUniqueOrThrow({ where: { id: sid } });
    await prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: new Date(Date.now() - (row.idleMinutes + 2) * 60_000) } });
    expect(await validateSession(sid, id)).toBe(false);
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: sid } })).revokedReason).toBe("idle");
  });

  it("«cerrar todas las demás» conserva solo la sesión actual", async () => {
    const a = await login();
    const b = await login();
    const c = await login();
    expect(await revokeUserSessions(a.id, "user", c.sid)).toBeGreaterThanOrEqual(2);
    expect(await validateSession(a.sid, a.id)).toBe(false);
    expect(await validateSession(b.sid, b.id)).toBe(false);
    expect(await validateSession(c.sid, c.id)).toBe(true);
  });

  it("si el administrador cambia la contraseña o da de baja, las sesiones se cierran", async () => {
    const { id, sid } = await login();
    const admin = await loadUser("superadmin");
    const u = await prisma.user.findUniqueOrThrow({ where: { id }, include: { sites: true, checkpoints: true } });
    const r = await saveUser(admin, id, {
      name: u.name,
      username: u.username,
      email: u.email,
      roleId: u.roleId,
      active: "on",
      password: "una frase nueva y larga 2026",
      siteIds: u.sites.map((s) => s.siteId),
      checkpointIds: u.checkpoints.map((c) => c.checkpointId),
    });
    expect(r.ok).toBe(true);
    expect(await validateSession(sid, id)).toBe(false);
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: sid } })).revokedReason).toBe("password_change");
    // Restaura la contraseña de demo
    const { hashPassword } = await import("@/lib/auth/password");
    await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword("Demo2026!") } });
    await expect(authenticateCredentials({ username: USER, password: "una frase nueva y larga 2026" }, headers())).rejects.toBeInstanceOf(LoginError);
    await clearFailures(`login:pair:${ip}:${USER}`);
  });

  it("el administrador puede cerrar todas las sesiones de un usuario", async () => {
    const { id, sid } = await login();
    await adminUserAction(await loadUser("superadmin"), id, "signout");
    expect(await validateSession(sid, id)).toBe(false);
  });
});

describe("JWT y cookies", () => {
  it("el JWT con más de 12 h desde el inicio de sesión se rechaza aunque haya actividad", async () => {
    const { authConfig } = await import("@/lib/auth/auth.config");
    const jwt = authConfig.callbacks.jwt as (a: { token: Record<string, unknown>; user?: unknown }) => unknown;
    const now = Date.now();
    expect(jwt({ token: { uid: "x", authTime: now - 13 * 3600_000, lastActivity: now - 1000, idleMinutes: 30 } })).toBeNull();
    expect(jwt({ token: { uid: "x", lastActivity: now - 1000, idleMinutes: 30 } })).toBeNull(); // token anterior sin authTime
    expect(jwt({ token: { uid: "x", authTime: now - 3600_000, lastActivity: now - 1000, idleMinutes: 30 } })).not.toBeNull();
  });

  it("con HTTPS la cookie usa prefijo __Host-, Secure, HttpOnly y SameSite=Strict", async () => {
    vi.resetModules();
    const prev = process.env.AUTH_URL;
    process.env.AUTH_URL = "https://sca.example.mx";
    try {
      const { authConfig } = await import("@/lib/auth/auth.config");
      const c = authConfig.cookies.sessionToken;
      expect(c.name.startsWith("__Host-")).toBe(true);
      expect(c.options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/", secure: true });
      expect(authConfig.cookies.csrfToken.name.startsWith("__Host-")).toBe(true);
    } finally {
      process.env.AUTH_URL = prev;
      vi.resetModules();
    }
  });
});

describe("alcance de administradores (IDOR)", () => {
  it("un administrador limitado a un sitio no opera usuarios de otro sitio ni crea cuentas organizacionales", async () => {
    const admin = await loadUser("superadmin");
    const mxl = await prisma.site.findFirstOrThrow({ where: { code: "MXL" } });
    const scoped = { ...admin, roleKey: "SECURITY_MANAGER", siteIds: [mxl.id] };
    const tijUser = await prisma.user.findUniqueOrThrow({ where: { username: "guardia.tij1" }, include: { sites: true, checkpoints: true } });
    await expect(adminUserAction(scoped, tijUser.id, "signout")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(adminUserAction(scoped, tijUser.id, "reset2fa")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      saveUser(scoped, tijUser.id, {
        name: tijUser.name,
        username: tijUser.username,
        email: tijUser.email,
        roleId: tijUser.roleId,
        active: "on",
        siteIds: [mxl.id],
        checkpointIds: [],
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const auditorRole = await prisma.role.findFirstOrThrow({ where: { key: "AUDITOR" } });
    await expect(
      saveUser(scoped, null, { name: "Cuenta Escalada", username: "escalada.x", email: "escalada.x@demo-logistica.example.mx", roleId: auditorRole.id, active: "on", password: "frase muy larga de prueba 77", siteIds: [], checkpointIds: [] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

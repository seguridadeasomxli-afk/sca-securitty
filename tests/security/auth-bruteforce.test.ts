import "./helpers";
import { randomInt } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { authenticateCredentials, LoginError } from "@/lib/auth/login";
import { LOGIN_RULES } from "@/lib/auth/throttle";
import { prisma } from "@/lib/db";
import { clearFailures } from "@/lib/rate-limit";

/**
 * SEC-008/009/010: el inicio de sesión no revela cuentas (mensaje ni tiempo) y resiste fuerza
 * bruta, password spraying y suplantación de IP en X-Forwarded-For.
 */
const PASSWORD = "Demo2026!";
const usedKeys = new Set<string>();
const usedUsers = new Set<string>();

function freshIp(): string {
  return `198.51.${randomInt(0, 255)}.${randomInt(1, 254)}`; // TEST-NET-2
}

function headers(ip: string, xff?: string) {
  const h = new Headers({ "user-agent": "vitest-security" });
  h.set("x-forwarded-for", xff ?? ip);
  return h;
}

async function attempt(username: string, password: string, ip: string, xff?: string): Promise<string> {
  usedKeys.add(`login:pair:${ip}:${username}`);
  usedKeys.add(`login:user:${username}`);
  usedKeys.add(`login:ip:${ip}`);
  try {
    await authenticateCredentials({ username, password, totp: "" }, headers(ip, xff));
    return "ok";
  } catch (err) {
    // La contraseña fue correcta y la cuenta tiene segundo factor: para estas pruebas equivale a "entró"
    if (err instanceof LoginError && err.code === "mfa_required") return "ok";
    if (err instanceof LoginError) return err.code;
    throw err;
  }
}

async function median(fn: () => Promise<unknown>, n = 5): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    await fn();
    times.push(performance.now() - t);
  }
  return times.sort((a, b) => a - b)[Math.floor(n / 2)]!;
}

afterAll(async () => {
  await Promise.all([...usedKeys].map((k) => clearFailures(k)));
  await prisma.user.updateMany({ where: { username: { in: [...usedUsers] } }, data: { failedLoginCount: 0, lockedUntil: null } });
  await prisma.securityAlert.deleteMany({ where: { details: { path: ["test"], equals: true } } });
  await prisma.securityAlert.deleteMany({ where: { OR: [{ dedupeKey: { startsWith: "ip:198.51." } }, { dedupeKey: { startsWith: "account:ataque-" } }, { dedupeKey: "account:auditor" }] } });
});

describe("enumeración de usuarios (SEC-009)", () => {
  it("usuario inexistente, contraseña incorrecta y cuenta inactiva dan el mismo código", async () => {
    const ip = freshIp();
    expect(await attempt("no-existe-xyz", "Cualquier cosa 123", ip)).toBe("invalid");
    expect(await attempt("auditor", "Contraseña equivocada 1", ip)).toBe("invalid");
    usedUsers.add("auditor");
    await clearFailures(`login:pair:${ip}:auditor`);
    await clearFailures("login:user:auditor");
  });

  it("el tiempo de respuesta no distingue cuentas existentes (Argon2 siempre se calcula)", async () => {
    const ip = freshIp();
    const unknown = await median(() => attempt(`fantasma-${randomInt(1e6)}`, "Contraseña equivocada 1", ip));
    await clearFailures(`login:ip:${ip}`);
    const existing = await median(async () => {
      const r = await attempt("auditor", "Contraseña equivocada 1", ip);
      await clearFailures(`login:pair:${ip}:auditor`);
      await clearFailures("login:user:auditor");
      return r;
    });
    await clearFailures(`login:ip:${ip}`);
    // Sin la verificación ficticia, el usuario inexistente respondía ~20× más rápido
    expect(unknown / existing).toBeGreaterThan(0.6);
    expect(unknown / existing).toBeLessThan(1.7);
  });
});

describe("fuerza bruta y bloqueo progresivo (SEC-010)", () => {
  it("tras 5 fallos desde la misma IP, ni la contraseña correcta entra (espera exponencial)", async () => {
    const ip = freshIp();
    usedUsers.add("auditor");
    for (let i = 0; i < LOGIN_RULES.pair.threshold; i++) expect(await attempt("auditor", `mala-${i}-contraseña`, ip)).toBe("invalid");
    expect(await attempt("auditor", PASSWORD, ip)).toBe("rate_limited");
    // Desde otra IP el guardia legítimo sigue entrando: el atacante no bloquea la cuenta con una sola IP
    expect(await attempt("auditor", PASSWORD, freshIp())).toBe("ok");
  });

  it("una cuenta inexistente se bloquea igual que una real (sin oráculo de existencia)", async () => {
    const ip = freshIp();
    const ghost = `ataque-${randomInt(1e6)}`;
    for (let i = 0; i < LOGIN_RULES.pair.threshold; i++) await attempt(ghost, `mala-${i}-contraseña`, ip);
    expect(await attempt(ghost, PASSWORD, ip)).toBe("rate_limited");
  });

  it("10 fallos desde IPs distintas bloquean la cuenta, la marcan en BD y generan alerta", async () => {
    usedUsers.add("auditor");
    await clearFailures("login:user:auditor");
    for (let i = 0; i < LOGIN_RULES.user.threshold; i++) expect(await attempt("auditor", `mala-${i}-contraseña`, freshIp())).toBe("invalid");
    expect(await attempt("auditor", PASSWORD, freshIp())).toBe("rate_limited");
    const u = await prisma.user.findUniqueOrThrow({ where: { username: "auditor" } });
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const alert = await prisma.securityAlert.findFirst({ where: { type: "ACCOUNT_LOCKED", dedupeKey: "account:auditor" } });
    expect(alert).not.toBeNull();
    await clearFailures("login:user:auditor");
    await prisma.user.update({ where: { username: "auditor" }, data: { lockedUntil: null, failedLoginCount: 0 } });
  });

  it("password spraying: 20 usuarios distintos desde una IP bloquean la IP y alertan", async () => {
    const ip = freshIp();
    for (let i = 0; i < LOGIN_RULES.ip.threshold; i++) expect(await attempt(`ataque-spray-${i}`, "Primavera2026!!", ip)).toBe("invalid");
    expect(await attempt("supervisor.mxl", PASSWORD, ip)).toBe("rate_limited");
    const alert = await prisma.securityAlert.findFirst({ where: { type: "BRUTE_FORCE", dedupeKey: `ip:${ip}` } });
    expect(alert).not.toBeNull();
  });

  it("falsificar X-Forwarded-For no evade el límite (se usa el valor del proxy)", async () => {
    const realIp = freshIp();
    usedUsers.add("auditor");
    for (let i = 0; i < LOGIN_RULES.pair.threshold; i++) {
      const forged = `${freshIp()}, ${realIp}`; // el cliente antepone una IP inventada; Caddy agrega la real
      expect(await attempt("auditor", `mala-${i}-contraseña`, realIp, forged)).toBe("invalid");
    }
    expect(await attempt("auditor", PASSWORD, realIp, `10.9.9.9, ${realIp}`)).toBe("rate_limited");
    await clearFailures("login:user:auditor");
  });

  it("los fallos de TOTP también cuentan (no hay intentos ilimitados de 2FA)", async () => {
    const { encrypt } = await import("@/lib/crypto");
    const ip = freshIp();
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "anfitrion.mxl" } });
    usedUsers.add("anfitrion.mxl");
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true, totpSecret: encrypt("JBSWY3DPEHPK3PXP") } });
    try {
      for (let i = 0; i < LOGIN_RULES.pair.threshold; i++) {
        usedKeys.add(`login:pair:${ip}:anfitrion.mxl`);
        try {
          await authenticateCredentials({ username: "anfitrion.mxl", password: PASSWORD, totp: "000000" }, headers(ip));
        } catch (e) {
          expect((e as LoginError).code).toBe("mfa_invalid");
        }
      }
      expect(await attempt("anfitrion.mxl", PASSWORD, ip)).toBe("rate_limited");
    } finally {
      await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: user.totpEnabled, totpSecret: user.totpSecret } });
      await clearFailures("login:user:anfitrion.mxl");
    }
  });
});

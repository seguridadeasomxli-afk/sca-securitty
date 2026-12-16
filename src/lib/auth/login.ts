import { z } from "zod";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { clearFailures, getFailures, recordFailure } from "@/lib/rate-limit";
import { clientIpFromHeaders } from "@/lib/request-meta";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import { DEFAULT_IDLE_MINUTES } from "./auth.config";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import { PIN_MAX_FAILURES, verifyDeviceProof, verifyPin, type ActiveDevice } from "./devices";
import { consumeRecoveryCode, consumeTotp, hasStrongFactor, mfaStatus, webauthnVerifyLogin } from "./mfa";
import { burnPasswordCheck, hashPassword, needsRehash, verifyPassword } from "./password";
import { createSession } from "./sessions";
import { noteLoginDevice, setKnownDeviceCookie } from "./login-devices";
import { log } from "@/lib/log";
import { backoffSeconds, LOGIN_RULES, retryAfter } from "./throttle";

/**
 * Autenticación por credenciales (sin dependencia de Auth.js, para poder probarla).
 * Errores: siempre `LoginError` con un código; el mensaje al usuario es genérico (SEC-009).
 */
export type LoginErrorCode = "invalid" | "mfa_required" | "mfa_invalid" | "rate_limited" | "device_required";
export type MfaMethod = "totp" | "webauthn" | "recovery";

export class LoginError extends Error {
  constructor(
    public readonly code: LoginErrorCode,
    public readonly methods: MfaMethod[] = [],
  ) {
    super(code);
    this.name = "LoginError";
  }
}

const credentialsSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(120),
  password: z.string().min(1).max(512),
  totp: z.string().trim().max(10).optional().or(z.literal("")),
  recovery: z.string().trim().max(20).optional().or(z.literal("")),
  webauthn: z.string().max(8000).optional().or(z.literal("")), // AuthenticationResponseJSON
  challengeId: z.string().max(64).optional().or(z.literal("")),
  // Prueba de posesión de la tableta registrada (SEC-005, D-S01)
  deviceId: z.string().max(40).optional().or(z.literal("")),
  deviceChallengeId: z.string().max(64).optional().or(z.literal("")),
  deviceSignature: z.string().max(200).optional().or(z.literal("")),
});

/** Los oficiales de caseta solo entran desde una tableta registrada (D-S01). */
const DEVICE_ONLY_ROLES: ReadonlySet<string> = new Set(["GUARD"]);

export interface LoginResult {
  id: string;
  name: string;
  email: string;
  role: string;
  idleMinutes: number;
  /** Id de la sesión del servidor (SEC-006), viaja cifrado dentro del JWT. */
  sid: string;
  /** Tableta registrada desde la que se inició sesión. */
  deviceId: string | null;
}

export async function authenticateCredentials(raw: unknown, headers: { get(name: string): string | null }): Promise<LoginResult> {
  const parsed = credentialsSchema.safeParse(raw);
  if (!parsed.success) throw new LoginError("invalid");
  const { username, password, totp, recovery, webauthn, challengeId, deviceId, deviceChallengeId, deviceSignature } = parsed.data;
  const ip = clientIpFromHeaders(headers);
  const userAgent = headers.get("user-agent")?.slice(0, 500) ?? null;
  const now = Date.now();
  const keys = { pair: `login:pair:${ip ?? "?"}:${username}`, user: `login:user:${username}`, ip: `login:ip:${ip ?? "?"}` };

  // 0) Tableta registrada: el reto se consume aunque falle lo demás (un solo uso)
  const device: ActiveDevice | null = deviceId ? await verifyDeviceProof({ deviceId, challengeId: deviceChallengeId, signature: deviceSignature }, now) : null;

  // 1) Bloqueo progresivo (idéntico exista o no la cuenta: SEC-009/SEC-010). Desde una
  //    tableta registrada no aplica el contador por usuario (D-S12): un atacante fuera de la
  //    caseta no puede bloquear a los oficiales; siguen el de usuario+IP, el de IP y el del PIN.
  const [pairF, userF, ipF] = await Promise.all([getFailures(keys.pair), getFailures(keys.user), getFailures(keys.ip)]);
  const wait = Math.max(
    retryAfter(pairF, LOGIN_RULES.pair, now),
    device ? 0 : retryAfter(userF, LOGIN_RULES.user, now),
    retryAfter(ipF, LOGIN_RULES.ip, now),
  );
  if (wait > 0) {
    await burnPasswordCheck(password);
    await writeAudit({ userId: null, action: "LOGIN_FAILED", entityType: "User", entityId: null, after: { username, reason: "throttled", retryAfter: wait }, ip, userAgent });
    throw new LoginError("rate_limited");
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ username }, { email: username }], deletedAt: null },
    include: { role: true, sites: { select: { siteId: true } } },
  });

  // 2) Siempre se calcula Argon2 (cuenta real o ficticia) para igualar el tiempo. Un PIN de
  //    6 dígitos solo se acepta desde una tableta registrada (las contraseñas miden ≥ 12).
  const pinAttempt = !!device && /^\d{6}$/.test(password);
  const pinUsable = !!user?.pinHash && user.pinFailedCount < PIN_MAX_FAILURES;
  const valid = !user
    ? await burnPasswordCheck(password)
    : pinAttempt
      ? pinUsable
        ? await verifyPin(user.id, user.pinHash!, password)
        : await burnPasswordCheck(password)
      : await verifyPassword(user.passwordHash, password);

  const fail = async (reason: string): Promise<never> => {
    const [p, u, i] = await Promise.all([
      recordFailure(keys.pair, LOGIN_RULES.pair.windowSeconds, now),
      device ? Promise.resolve({ count: 0 }) : recordFailure(keys.user, LOGIN_RULES.user.windowSeconds, now),
      recordFailure(keys.ip, LOGIN_RULES.ip.windowSeconds, now),
    ]);
    await writeAudit({
      userId: user?.id ?? null,
      action: "LOGIN_FAILED",
      entityType: "User",
      entityId: user?.id ?? null,
      after: { username, reason, deviceId: device?.id ?? null, failures: { pair: p.count, user: u.count, ip: i.count } },
      ip,
      userAgent,
    });
    const userLock = backoffSeconds(u.count, LOGIN_RULES.user);
    if (userLock && user) {
      await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: u.count, lockedUntil: new Date(now + userLock * 1000) } });
    }
    if (u.count === LOGIN_RULES.user.threshold) {
      await raiseSecurityAlert({
        type: "ACCOUNT_LOCKED",
        severity: "HIGH",
        title: `Cuenta bloqueada temporalmente por intentos fallidos: ${username}`,
        details: { username, exists: !!user, failures: u.count, lastIp: ip },
        dedupeKey: `account:${username}`,
      });
    }
    if (i.count === LOGIN_RULES.ip.threshold) {
      await raiseSecurityAlert({
        type: "BRUTE_FORCE",
        severity: "HIGH",
        title: `Posible ataque de fuerza bruta o password spraying desde ${ip ?? "IP desconocida"}`,
        details: { ip, failures: i.count, lastUsername: username },
        dedupeKey: `ip:${ip}`,
      });
    }
    throw reason === "bad_mfa" ? new LoginError("mfa_invalid") : reason === "device_required" ? new LoginError("device_required") : new LoginError("invalid");
  };

  if (!user) return fail("unknown_user");
  if (!user.active) return fail("inactive");
  if (!valid) {
    if (pinAttempt && pinUsable) {
      const n = user.pinFailedCount + 1;
      await prisma.user.update({ where: { id: user.id }, data: { pinFailedCount: n } });
      if (n === PIN_MAX_FAILURES) {
        await raiseSecurityAlert({
          type: "ACCOUNT_LOCKED",
          severity: "MEDIUM",
          title: `PIN de caseta bloqueado por intentos fallidos: ${username}`,
          details: { username, deviceId: device?.id, failures: n },
          dedupeKey: `pin:${username}`,
        });
      }
    }
    return fail(pinAttempt ? (pinUsable ? "bad_pin" : "pin_unavailable") : "bad_password");
  }

  // 3) Tableta: obligatoria para oficiales; debe pertenecer a un sitio del usuario
  const orgWide = ORG_WIDE_ROLES.has(user.role.key);
  const deviceInScope = !!device && (orgWide || user.sites.some((s) => s.siteId === device.siteId));
  if (DEVICE_ONLY_ROLES.has(user.role.key) && !deviceInScope) return fail("device_required");
  const sessionDevice = deviceInScope ? device : null;

  // 4) Segundo factor (SEC-007). Sin factor inscrito, la sesión queda limitada a la
  //    inscripción si el rol lo exige (ver mfa-policy y session.ts).
  const mfa = await mfaStatus(user.id);
  let usedRecovery = false;
  // Oficial en su tableta registrada: la tableta es el factor de posesión y el PIN o la
  // contraseña el de conocimiento (D-S01).
  const deviceFactor = !!sessionDevice && DEVICE_ONLY_ROLES.has(user.role.key);
  if (hasStrongFactor(mfa) && !deviceFactor) {
    const methods: MfaMethod[] = [...(mfa.totp ? (["totp"] as const) : []), ...(mfa.webauthn ? (["webauthn"] as const) : []), ...(mfa.recoveryRemaining ? (["recovery"] as const) : [])];
    let ok: boolean;
    if (totp) ok = mfa.totp && (await consumeTotp(user, totp, now));
    else if (webauthn && challengeId) {
      try {
        ok = mfa.webauthn > 0 && (await webauthnVerifyLogin(user.id, challengeId, JSON.parse(webauthn)));
      } catch {
        ok = false;
      }
    } else if (recovery) ok = usedRecovery = await consumeRecoveryCode(user.id, recovery);
    else throw new LoginError("mfa_required", methods);
    if (!ok) return fail("bad_mfa");
  }

  const mfaMethod = deviceFactor
    ? pinAttempt
      ? "device-pin"
      : "device-password"
    : totp && mfa.totp
      ? "totp"
      : webauthn && mfa.webauthn
        ? "webauthn"
        : usedRecovery
          ? "recovery"
          : "none";
  await Promise.all([clearFailures(keys.pair), clearFailures(keys.user)]);
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), ...(pinAttempt ? { pinFailedCount: 0 } : {}) },
  });
  // Migración transparente de hashes con parámetros anteriores
  if (!pinAttempt && needsRehash(user.passwordHash)) {
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
  }
  await writeAudit({
    userId: user.id,
    action: "LOGIN",
    entityType: "User",
    entityId: user.id,
    after: { mfa: mfaMethod, deviceId: sessionDevice?.id ?? null },
    ip,
    userAgent,
  });
  if (usedRecovery) {
    await writeAudit({ userId: user.id, action: "MFA_RECOVERY_USED", entityType: "User", entityId: user.id, after: { remaining: mfa.recoveryRemaining - 1 }, ip, userAgent });
  }

  if (sessionDevice) {
    await prisma.device.update({ where: { id: sessionDevice.id }, data: { lastSeenAt: new Date(now) } });
  }
  // SEC-026: aviso si entra desde un navegador que esta cuenta no había usado
  try {
    const kd = await noteLoginDevice(user, { cookieHeader: headers.get("cookie"), ip, userAgent, now });
    await setKnownDeviceCookie(kd.cookieValue);
  } catch (e) {
    log.error("auth.known_device_failed", { userId: user.id, err: e });
  }
  const idleMinutes = user.role.idleTimeoutMinutes ?? DEFAULT_IDLE_MINUTES;
  // Sesión nueva en cada inicio de sesión: el id nunca se reutiliza (sin fijación de sesión)
  const { sid } = await createSession({ userId: user.id, idleMinutes, ip, userAgent, mfaMethod, deviceId: sessionDevice?.id ?? null });
  return { id: user.id, name: user.name, email: user.email, role: user.role.key, idleMinutes, sid, deviceId: sessionDevice?.id ?? null };
}

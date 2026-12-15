import { z } from "zod";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { decrypt } from "@/lib/crypto";
import { clearFailures, getFailures, recordFailure } from "@/lib/rate-limit";
import { clientIpFromHeaders } from "@/lib/request-meta";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import { DEFAULT_IDLE_MINUTES } from "./auth.config";
import { burnPasswordCheck, verifyPassword } from "./password";
import { backoffSeconds, LOGIN_RULES, retryAfter } from "./throttle";
import { verifyTotp } from "./totp";

/**
 * Autenticación por credenciales (sin dependencia de Auth.js, para poder probarla).
 * Errores: siempre `LoginError` con un código; el mensaje al usuario es genérico (SEC-009).
 */
export type LoginErrorCode = "invalid" | "totp_required" | "totp_invalid" | "rate_limited";

export class LoginError extends Error {
  constructor(public readonly code: LoginErrorCode) {
    super(code);
    this.name = "LoginError";
  }
}

const credentialsSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(120),
  password: z.string().min(1).max(512),
  totp: z.string().trim().max(10).optional().or(z.literal("")),
});

export interface LoginResult {
  id: string;
  name: string;
  email: string;
  role: string;
  idleMinutes: number;
}

export async function authenticateCredentials(raw: unknown, headers: { get(name: string): string | null }): Promise<LoginResult> {
  const parsed = credentialsSchema.safeParse(raw);
  if (!parsed.success) throw new LoginError("invalid");
  const { username, password, totp } = parsed.data;
  const ip = clientIpFromHeaders(headers);
  const userAgent = headers.get("user-agent")?.slice(0, 500) ?? null;
  const now = Date.now();
  const keys = { pair: `login:pair:${ip ?? "?"}:${username}`, user: `login:user:${username}`, ip: `login:ip:${ip ?? "?"}` };

  // 1) Bloqueo progresivo (idéntico exista o no la cuenta: SEC-009/SEC-010)
  const [pairF, userF, ipF] = await Promise.all([getFailures(keys.pair), getFailures(keys.user), getFailures(keys.ip)]);
  const wait = Math.max(
    retryAfter(pairF, LOGIN_RULES.pair, now),
    retryAfter(userF, LOGIN_RULES.user, now),
    retryAfter(ipF, LOGIN_RULES.ip, now),
  );
  if (wait > 0) {
    await burnPasswordCheck(password);
    await writeAudit({ userId: null, action: "LOGIN_FAILED", entityType: "User", entityId: null, after: { username, reason: "throttled", retryAfter: wait }, ip, userAgent });
    throw new LoginError("rate_limited");
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ username }, { email: username }], deletedAt: null },
    include: { role: true },
  });

  // 2) Siempre se calcula Argon2 (cuenta real o ficticia) para igualar el tiempo
  const valid = user ? await verifyPassword(user.passwordHash, password) : await burnPasswordCheck(password);

  const fail = async (reason: string): Promise<never> => {
    const [p, u, i] = await Promise.all([
      recordFailure(keys.pair, LOGIN_RULES.pair.windowSeconds, now),
      recordFailure(keys.user, LOGIN_RULES.user.windowSeconds, now),
      recordFailure(keys.ip, LOGIN_RULES.ip.windowSeconds, now),
    ]);
    await writeAudit({
      userId: user?.id ?? null,
      action: "LOGIN_FAILED",
      entityType: "User",
      entityId: user?.id ?? null,
      after: { username, reason, failures: { pair: p.count, user: u.count, ip: i.count } },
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
    throw reason === "bad_totp" ? new LoginError("totp_invalid") : new LoginError("invalid");
  };

  if (!user) return fail("unknown_user");
  if (!user.active) return fail("inactive");
  if (!valid) return fail("bad_password");

  if (user.totpEnabled && user.totpSecret) {
    if (!totp) throw new LoginError("totp_required");
    if (!verifyTotp(decrypt(user.totpSecret), totp)) return fail("bad_totp");
  }

  await Promise.all([clearFailures(keys.pair), clearFailures(keys.user)]);
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await writeAudit({ userId: user.id, action: "LOGIN", entityType: "User", entityId: user.id, ip, userAgent });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.key,
    idleMinutes: user.role.idleTimeoutMinutes ?? DEFAULT_IDLE_MINUTES,
  };
}

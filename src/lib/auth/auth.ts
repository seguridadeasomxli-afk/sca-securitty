import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { decrypt } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { authConfig, DEFAULT_IDLE_MINUTES } from "./auth.config";
import { verifyPassword } from "./password";
import { verifyTotp } from "./totp";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

class InvalidCredentials extends CredentialsSignin {
  code = "invalid";
}
class AccountLocked extends CredentialsSignin {
  code = "locked";
}
class TotpRequired extends CredentialsSignin {
  code = "totp_required";
}
class TotpInvalid extends CredentialsSignin {
  code = "totp_invalid";
}
class RateLimited extends CredentialsSignin {
  code = "rate_limited";
}

const credentialsSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(120),
  password: z.string().min(1).max(200),
  totp: z.string().trim().max(10).optional().or(z.literal("")),
});

function clientIp(request: Request): string | null {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  logger: {
    // Las credenciales inválidas ya quedan en la bitácora de auditoría; no se imprimen como error
    error(error) {
      if ((error as { type?: string }).type === "CredentialsSignin") return;
      console.error("[auth]", error);
    },
  },
  providers: [
    Credentials({
      credentials: { username: {}, password: {}, totp: {} },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidCredentials();
        const { username, password, totp } = parsed.data;
        const ip = clientIp(request);
        const userAgent = request.headers.get("user-agent");

        const rl = await rateLimit(`login:${ip ?? "unknown"}:${username}`, 10, 15 * 60);
        if (!rl.allowed) throw new RateLimited();

        const user = await prisma.user.findFirst({
          where: { OR: [{ username }, { email: username }], deletedAt: null },
          include: { role: true },
        });

        const fail = async (reason: string, userId?: string) => {
          await writeAudit({
            userId: userId ?? null,
            action: "LOGIN_FAILED",
            entityType: "User",
            entityId: userId ?? null,
            after: { username, reason },
            ip,
            userAgent,
          });
        };

        if (!user || !user.active) {
          await fail(user ? "inactive" : "unknown_user", user?.id);
          throw new InvalidCredentials();
        }
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          await fail("locked", user.id);
          throw new AccountLocked();
        }

        const valid = await verifyPassword(user.passwordHash, password);
        if (!valid) {
          const failed = user.failedLoginCount + 1;
          const lock = failed >= MAX_FAILED_ATTEMPTS;
          await prisma.user.update({
            where: { id: user.id },
            data: {
              failedLoginCount: lock ? 0 : failed,
              lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
            },
          });
          await fail(lock ? "bad_password_locked" : "bad_password", user.id);
          throw lock ? new AccountLocked() : new InvalidCredentials();
        }

        if (user.totpEnabled && user.totpSecret) {
          if (!totp) throw new TotpRequired();
          if (!verifyTotp(decrypt(user.totpSecret), totp)) {
            await fail("bad_totp", user.id);
            throw new TotpInvalid();
          }
        }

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
      },
    }),
  ],
});

import type { NextAuthConfig } from "next-auth";

/**
 * Configuración compatible con Edge (middleware). No importa Prisma ni Argon2.
 * El control de inactividad vive aquí para aplicarse en cada petición (D-008).
 */
export const DEFAULT_IDLE_MINUTES = 30;
const PUBLIC_PATHS = ["/login", "/api/auth", "/api/health", "/api/tareas"]; // /api/tareas se autentica con su propio token

export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
  trustHost: true,
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
      return !!auth?.user;
    },
    jwt({ token, user }) {
      const now = Date.now();
      if (user) {
        token.uid = user.id;
        token.role = user.role;
        token.idleMinutes = user.idleMinutes;
        token.lastActivity = now;
        return token;
      }
      const idle = (token.idleMinutes ?? DEFAULT_IDLE_MINUTES) * 60_000;
      if (typeof token.lastActivity === "number" && now - token.lastActivity > idle) {
        return null; // sesión expirada por inactividad
      }
      token.lastActivity = now;
      return token;
    },
    session({ session, token }) {
      if (token.uid) {
        session.user.id = token.uid;
        session.user.role = token.role ?? "";
        session.user.idleMinutes = token.idleMinutes ?? DEFAULT_IDLE_MINUTES;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;

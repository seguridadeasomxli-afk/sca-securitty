import type { NextAuthConfig } from "next-auth";

/**
 * Configuración compatible con Edge (proxy, antes middleware). No importa Prisma ni Argon2.
 * El control de inactividad vive aquí para aplicarse en cada petición (D-008).
 */
export const DEFAULT_IDLE_MINUTES = 30;
export const ABSOLUTE_SESSION_SECONDS = 12 * 60 * 60; // D-S02

/**
 * Cookies (SEC-006): HttpOnly, SameSite=Strict y, con HTTPS, prefijo `__Host-` (Secure, sin
 * Domain, Path=/). En la demo local por http se omite el prefijo porque exige Secure.
 */
const secure = (process.env.AUTH_URL ?? process.env.APP_URL ?? "").startsWith("https://");
const cookieOptions = { httpOnly: true, sameSite: "strict" as const, path: "/", secure };
const cookies = {
  sessionToken: { name: secure ? "__Host-sca.session" : "sca.session", options: cookieOptions },
  csrfToken: { name: secure ? "__Host-sca.csrf" : "sca.csrf", options: cookieOptions },
  callbackUrl: { name: secure ? "__Host-sca.callback" : "sca.callback", options: cookieOptions },
};

const PUBLIC_PATHS = ["/login", "/recuperar", "/divulgacion", "/.well-known", "/api/security-txt", "/api/auth", "/api/health", "/api/tareas", "/api/caseta/dispositivo/reto"]; // /api/tareas se autentica con su propio token

export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: ABSOLUTE_SESSION_SECONDS },
  cookies,
  useSecureCookies: secure,
  trustHost: true,
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
      if (auth?.user) return true;
      // Con un manejador propio en el proxy (CSP), Auth.js ya no redirige solo: se devuelve aquí
      const login = new URL("/login", request.nextUrl);
      login.searchParams.set("callbackUrl", request.nextUrl.href);
      return Response.redirect(login);
    },
    jwt({ token, user }) {
      const now = Date.now();
      if (user) {
        token.uid = user.id;
        token.role = user.role;
        token.idleMinutes = user.idleMinutes;
        token.sid = user.sid;
        token.authTime = now;
        token.lastActivity = now;
        return token;
      }
      // Expiración absoluta: no se renueva con el uso (la sesión del servidor también vence)
      if (typeof token.authTime !== "number" || now - token.authTime > ABSOLUTE_SESSION_SECONDS * 1000) return null;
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
        session.user.sid = token.sid;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;

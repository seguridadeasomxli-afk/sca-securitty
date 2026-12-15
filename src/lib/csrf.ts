import type { NextRequest } from "next/server";

/**
 * Defensa CSRF para route handlers que cambian estado (las Server Actions ya la traen):
 * el encabezado Origin (o Referer) debe ser el mismo host que atendió la petición.
 * Se combina con cookies SameSite=Lax y cuerpos JSON (que exigen preflight entre orígenes).
 */
export function isSameOrigin(req: NextRequest): boolean {
  const source = req.headers.get("origin") ?? req.headers.get("referer");
  if (!source) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(source).host === host;
  } catch {
    return false;
  }
}

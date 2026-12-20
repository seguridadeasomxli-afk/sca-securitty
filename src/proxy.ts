import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";
import { buildCsp, newNonce, permissionsPolicy } from "@/lib/security/csp";
import { bodyLimitFor } from "@/lib/security/limits-core";
import { REQUEST_ID_HEADER, requestIdFrom } from "@/lib/log";

// Next 16: el antiguo middleware se llama «proxy» (corre en Node). Verifica sesión (el callback
// `authorized` redirige al login) y fija la CSP con nonce por petición (SEC-012, D-S18).
const { auth } = NextAuth(authConfig);
const https = (process.env.AUTH_URL ?? process.env.APP_URL ?? "").startsWith("https://");

export default auth((req) => {
  // SEC-016: ID de correlación por petición (bitácora, referencia de errores, respuesta)
  const requestId = requestIdFrom(req.headers.get(REQUEST_ID_HEADER));
  // SEC-027: cuerpo declarado mayor al límite de la ruta → 413 antes de leerlo
  if (req.method !== "GET" && req.method !== "HEAD") {
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > bodyLimitFor(req.nextUrl.pathname, req.headers.has("next-action"))) {
      return NextResponse.json({ error: "Solicitud demasiado grande." }, { status: 413, headers: { "X-Request-Id": requestId } });
    }
  }
  const nonce = newNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development", https });
  const headers = new Headers(req.headers);
  // Next lee el nonce de este encabezado de la petición y lo pone en sus propios scripts
  headers.set("content-security-policy", csp);
  headers.set("x-nonce", nonce);
  headers.set(REQUEST_ID_HEADER, requestId);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("X-Request-Id", requestId);
  res.headers.set("Permissions-Policy", permissionsPolicy(req.nextUrl.pathname));
  return res;
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|brand/|manifest.webmanifest|sw.js|offline.html).*)"],
};

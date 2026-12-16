import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";
import { buildCsp, newNonce, permissionsPolicy } from "@/lib/security/csp";

// Next 16: el antiguo middleware se llama «proxy» (corre en Node). Verifica sesión (el callback
// `authorized` redirige al login) y fija la CSP con nonce por petición (SEC-012, D-S18).
const { auth } = NextAuth(authConfig);
const https = (process.env.AUTH_URL ?? process.env.APP_URL ?? "").startsWith("https://");

export default auth((req) => {
  const nonce = newNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development", https });
  const headers = new Headers(req.headers);
  // Next lee el nonce de este encabezado de la petición y lo pone en sus propios scripts
  headers.set("content-security-policy", csp);
  headers.set("x-nonce", nonce);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Permissions-Policy", permissionsPolicy(req.nextUrl.pathname));
  return res;
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|offline.html).*)"],
};

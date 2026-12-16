import type { NextConfig } from "next";
import { permissionsPolicy, STATIC_CSP } from "./src/lib/security/csp";

// CSP con nonce por petición: la fija el proxy (src/proxy.ts, SEC-012). Aquí solo encabezados fijos.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];


const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["@node-rs/argon2", "bullmq", "exceljs", "pg", "pdfkit"],
  // pdfkit lee sus métricas de fuente (AFM) desde disco en tiempo de ejecución
  // y la lista de contraseñas comprometidas se lee de data/ (SEC-008)
  outputFileTracingIncludes: { "/**": ["./node_modules/pdfkit/js/data/**", "./data/compromised-passwords.txt.gz"] },
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  // SEC-026: /.well-known/security.txt (RFC 9116) se genera con Expires siempre vigente
  async rewrites() {
    return [{ source: "/.well-known/security.txt", destination: "/api/security-txt" }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Archivos estáticos fuera del proxy: CSP fija sin scripts en línea y sin cámara.
      // Las páginas reciben CSP con nonce y Permissions-Policy desde el proxy (SEC-012).
      { source: "/offline.html", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }, { key: "Permissions-Policy", value: permissionsPolicy("/") }] },
      { source: "/sw.js", headers: [{ key: "Content-Security-Policy", value: STATIC_CSP }] },
      // El service worker siempre se revalida para que las actualizaciones lleguen a las tabletas
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;

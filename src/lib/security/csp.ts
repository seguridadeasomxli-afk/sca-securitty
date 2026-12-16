/**
 * Política de seguridad de contenido con nonce por petición (SEC-012, D-S18). Pura: la usa el
 * proxy (`src/proxy.ts`) y las pruebas.
 *
 * - script-src: solo scripts con el nonce de esta respuesta + 'strict-dynamic' (los que esos
 *   scripts carguen). Sin 'unsafe-inline' ni 'unsafe-eval' (salvo `next dev`, que usa eval).
 * - style-src conserva 'unsafe-inline': React y ECharts usan atributos `style`, que un nonce no
 *   cubre. Riesgo aceptado (D-S18): CSS inyectado no ejecuta código.
 */
export function buildCsp(nonce: string, opts: { dev?: boolean; https?: boolean } = {}): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "font-src 'self' data:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Solo con HTTPS: en la demo/E2E por http://localhost rompería las peticiones
    ...(opts.https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** CSP estricta para archivos estáticos que no pasan por el proxy (offline.html, sw.js). */
export const STATIC_CSP = buildCsp("static-no-scripts").replace(/ 'nonce-static-no-scripts' 'strict-dynamic'/, "");

/** 128 bits aleatorios en base64 (Web Crypto: disponible en el proxy). */
export function newNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b));
}

/** Permissions-Policy por ruta: la cámara (fotos, lector QR) solo en las pantallas de caseta. */
export function permissionsPolicy(pathname: string): string {
  const camera = pathname === "/caseta" || pathname.startsWith("/caseta/") ? "camera=(self)" : "camera=()";
  return `${camera}, microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`;
}

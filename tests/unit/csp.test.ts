import { describe, expect, it } from "vitest";
import { buildCsp, newNonce, permissionsPolicy, STATIC_CSP } from "@/lib/security/csp";

/** SEC-012: CSP con nonce, sin scripts en línea. */
describe("CSP", () => {
  it("script-src solo con nonce + strict-dynamic, sin unsafe-inline ni unsafe-eval en producción", () => {
    const csp = buildCsp("N0nce", { https: true });
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toBe("script-src 'self' 'nonce-N0nce' 'strict-dynamic'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });
  it("unsafe-eval solo en desarrollo; sin upgrade en http", () => {
    expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
    expect(buildCsp("n")).not.toContain("upgrade-insecure-requests");
  });
  it("estáticos: sin scripts en línea", () => {
    expect(STATIC_CSP).toContain("script-src 'self';");
    expect(STATIC_CSP).not.toMatch(/nonce|unsafe-inline'; style/);
  });
  it("nonce aleatorio de 128 bits", () => {
    const a = newNonce();
    expect(Buffer.from(a, "base64")).toHaveLength(16);
    expect(newNonce()).not.toBe(a);
  });
  it("cámara solo en caseta", () => {
    expect(permissionsPolicy("/caseta")).toContain("camera=(self)");
    expect(permissionsPolicy("/caseta/entrada/externo")).toContain("camera=(self)");
    expect(permissionsPolicy("/casetas")).toContain("camera=()");
    expect(permissionsPolicy("/admin/usuarios")).toContain("camera=()");
  });
});

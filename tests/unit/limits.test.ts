import { describe, expect, it } from "vitest";
import { BODY_LIMITS, bodyLimitFor, QuotaError } from "@/lib/security/limits-core";

/** SEC-027: límites de cuerpo por ruta (proxy). */
describe("límites de cuerpo por ruta", () => {
  it("cada tipo de petición tiene su límite", () => {
    expect(bodyLimitFor("/caseta/entrada/externo", true)).toBe(BODY_LIMITS.serverAction);
    expect(bodyLimitFor("/api/caseta/sync", false)).toBe(BODY_LIMITS.sync);
    expect(bodyLimitFor("/api/caseta/latido", false)).toBe(64 * 1024);
    expect(bodyLimitFor("/api/auth/callback/credentials", false)).toBe(64 * 1024);
    expect(bodyLimitFor("/login", false)).toBe(BODY_LIMITS.other);
  });

  it("el mensaje de cuota dice cuánto esperar", () => {
    expect(new QuotaError(42).message).toContain("42 s");
    expect(new QuotaError(0).message).toContain("1 s");
  });
});

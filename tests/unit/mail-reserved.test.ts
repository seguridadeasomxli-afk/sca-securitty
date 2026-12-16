import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { isReservedAddress } from "@/lib/mail";

describe("dominios reservados (RFC 2606) de la demo", () => {
  it("reconoce example.* y TLD reservados", () => {
    for (const a of ["ana@example.com", "ANA@Example.MX", "b@sub.example.org", "c@host.test", "d@x.invalid", "e@example"]) {
      expect(isReservedAddress(a), a).toBe(true);
    }
  });
  it("no confunde dominios reales", () => {
    for (const a of ["ana@notexample.com", "b@example.com.mx", "c@empresa.mx", "d@examples.com"]) {
      expect(isReservedAddress(a), a).toBe(false);
    }
  });
  it("ataque: dirección enorme se evalúa en tiempo lineal (ReDoS, SEC-019)", () => {
    const t = performance.now();
    isReservedAddress("@" + "a.".repeat(500_000) + "!");
    expect(performance.now() - t).toBeLessThan(200);
  });
});

import { describe, expect, it } from "vitest";
import { backoffSeconds, LOGIN_RULES, retryAfter } from "@/lib/auth/throttle";

describe("bloqueo progresivo (SEC-010)", () => {
  it("no bloquea antes del umbral y luego duplica la espera hasta el máximo", () => {
    const r = LOGIN_RULES.pair;
    expect(backoffSeconds(4, r)).toBe(0);
    expect(backoffSeconds(5, r)).toBe(30);
    expect(backoffSeconds(6, r)).toBe(60);
    expect(backoffSeconds(7, r)).toBe(120);
    expect(backoffSeconds(50, r)).toBe(15 * 60);
  });

  it("el umbral por usuario es mayor que por pareja (evita DoS de cuentas de caseta)", () => {
    expect(LOGIN_RULES.user.threshold).toBeGreaterThan(LOGIN_RULES.pair.threshold);
  });

  it("calcula el tiempo restante desde el último fallo", () => {
    const now = 1_000_000;
    expect(retryAfter({ count: 5, lastAt: now - 10_000 }, LOGIN_RULES.pair, now)).toBe(20);
    expect(retryAfter({ count: 5, lastAt: now - 31_000 }, LOGIN_RULES.pair, now)).toBe(0);
    expect(retryAfter({ count: 2, lastAt: now }, LOGIN_RULES.pair, now)).toBe(0);
  });
});

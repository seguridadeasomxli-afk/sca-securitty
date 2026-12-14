import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { currentTotp, generateTotpSecret, totpUri, verifyTotp } from "@/lib/auth/totp";

describe("contraseñas Argon2id", () => {
  it("genera hash argon2id y verifica", async () => {
    const h = await hashPassword("Seguridad#2026");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "Seguridad#2026")).toBe(true);
    expect(await verifyPassword(h, "seguridad#2026")).toBe(false);
    expect(await verifyPassword("hash-corrupto", "x")).toBe(false);
  });
});

describe("TOTP (2FA)", () => {
  it("acepta el código vigente y rechaza otros", () => {
    const secret = generateTotpSecret();
    const code = currentTotp(secret);
    expect(verifyTotp(secret, code)).toBe(true);
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`)).toBe(true);
    expect(verifyTotp(secret, code === "000000" ? "111111" : "000000")).toBe(false);
    expect(verifyTotp(secret, "12ab56")).toBe(false);
  });

  it("genera URI otpauth para la app de autenticación", () => {
    expect(totpUri(generateTotpSecret(), "guardia.mxl1")).toMatch(/^otpauth:\/\/totp\/SCA%20Control%20de%20Accesos:guardia\.mxl1\?/);
  });
});

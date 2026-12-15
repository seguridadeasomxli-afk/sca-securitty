import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkNewPassword, hibpCount, isLocallyCompromised } from "@/lib/auth/password-policy";
import { normalizePassword, passwordIssues } from "@/lib/validation/password";

describe("reglas NIST 800-63B (SEC-008)", () => {
  it("rechaza repeticiones y secuencias", () => {
    expect(passwordIssues("aaaaaaaaaaaa")).toContain("no puede ser una repetición ni una secuencia");
    expect(passwordIssues("abababababab")).toContain("no puede ser una repetición ni una secuencia");
    expect(passwordIssues("123456789012".slice(0, 9) + "abc")).toEqual([]);
    expect(passwordIssues("abcdefghijklm")).toContain("no puede ser una repetición ni una secuencia");
    expect(passwordIssues("987654321098".replace("098", "210"))).toEqual([]);
  });

  it("rechaza datos personales y palabras del sistema", () => {
    expect(passwordIssues("juan.perez.2026!", { username: "juan.perez" })).toContain("no puede contener tu nombre ni tu usuario");
    expect(passwordIssues("MiNombreEsLorena", { name: "Lorena Díaz" })).toContain("no puede contener tu nombre ni tu usuario");
    expect(passwordIssues("Seguridad2026!!")).toContain("no puede basarse en el nombre del sistema");
  });

  it("acepta frases con espacios y Unicode; no hay tope de 64 en caracteres útiles", () => {
    expect(passwordIssues("el café de la caseta está frío")).toEqual([]);
    expect(passwordIssues("x".repeat(129))).toContain("debe tener como máximo 128 caracteres");
  });

  it("normaliza con NFKC", () => {
    expect(normalizePassword("ｃａｆé")).toBe(normalizePassword("café"));
  });
});

describe("contraseñas comprometidas", () => {
  afterEach(() => {
    delete process.env.PASSWORD_BREACH_CHECK;
    vi.restoreAllMocks();
  });

  it("la lista local detecta contraseñas comunes sin importar mayúsculas", async () => {
    expect(isLocallyCompromised("ManchesterUnited")).toBe(true);
    expect(await checkNewPassword("ManchesterUnited")).toMatch(/filtradas o comunes/);
    expect(await checkNewPassword("tortuga violeta sube al cerro")).toBeNull();
  });

  it("HIBP usa k-anonimato: solo envía 5 caracteres del SHA-1", async () => {
    process.env.PASSWORD_BREACH_CHECK = "hibp";
    const pw = "una frase cualquiera 42";
    const sha1 = createHash("sha1").update(pw).digest("hex").toUpperCase();
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`);
      expect(String(url)).not.toContain(sha1.slice(5));
      return new Response(`0000000000000000000000000000000000A:1\r\n${sha1.slice(5)}:37\r\n`);
    });
    expect(await hibpCount(pw, fetchMock as unknown as typeof fetch)).toBe(37);
  });

  it("HIBP desactivado o caído no bloquea (se usa solo la lista local)", async () => {
    expect(await hibpCount("lo que sea 123456")).toBeNull();
    process.env.PASSWORD_BREACH_CHECK = "hibp";
    const failing = vi.fn(async () => {
      throw new Error("sin red");
    });
    expect(await hibpCount("lo que sea 123456", failing as unknown as typeof fetch)).toBeNull();
  });
});

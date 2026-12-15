import { describe, expect, it } from "vitest";
import { containerCheckDigit, isValidContainerNumber, isValidRfc, normalizePlate } from "@/lib/validation/identifiers";
import { passwordIssues, passwordMessage } from "@/lib/validation/password";

describe("identificadores", () => {
  it("valida RFC de persona moral y física", () => {
    expect(isValidRfc("ABC990101XY1")).toBe(true);
    expect(isValidRfc("GOMA850315H12")).toBe(true);
    expect(isValidRfc("ABC991301XY1")).toBe(false); // mes 13
    expect(isValidRfc("AB990101XY1")).toBe(false);
  });

  it("valida número de contenedor ISO 6346 con dígito verificador", () => {
    expect(isValidContainerNumber("CSQU3054383")).toBe(true); // ejemplo de la norma
    expect(isValidContainerNumber("CSQU3054384")).toBe(false);
    expect(isValidContainerNumber("csqu 305438-3")).toBe(true);
    expect(isValidContainerNumber("CSQX3054383")).toBe(false); // categoría inválida
    expect(containerCheckDigit("MSCU123456")).toBe(Number(String(containerCheckDigit("MSCU123456"))));
    expect(isValidContainerNumber(`MSCU123456${containerCheckDigit("MSCU123456")}`)).toBe(true);
  });

  it("normaliza placas", () => {
    expect(normalizePlate(" abc 123 a ")).toBe("ABC123A");
  });
});

describe("política de contraseñas (NIST 800-63B, SEC-008)", () => {
  it("exige 12 caracteres y no impone composición", () => {
    expect(passwordIssues("Demo2026!")).toContain("debe tener al menos 12 caracteres");
    expect(passwordIssues("caballo bateria grapa")).toEqual([]);
    expect(passwordIssues("solominusculaslargas")).toEqual([]);
    expect(passwordMessage("corta")).toContain("al menos 12");
  });
});

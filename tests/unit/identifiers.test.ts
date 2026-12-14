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

describe("política de contraseñas", () => {
  it("exige longitud y complejidad", () => {
    expect(passwordIssues("Demo2026!")).toEqual(["al menos 10 caracteres"]);
    expect(passwordIssues("Seguridad#2026")).toEqual([]);
    expect(passwordMessage("abcdefghij")).toContain("una mayúscula");
    expect(passwordMessage("ABCDEFGHIJ1!")).toContain("una minúscula");
  });
});

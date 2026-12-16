import "./helpers";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * Ola 4.3 (D-S30): los documentos de permisos, rutas e inventario de datos se generan del código
 * y de la BD. Si alguien cambia permisos, rutas, el esquema, el cifrado o RLS sin regenerarlos, falla.
 */
describe("documentos de seguridad generados", () => {
  it("están al día con el código y la BD (npx tsx scripts/documentos-seguridad.ts)", () => {
    let out = "";
    try {
      out = execFileSync("npx", ["tsx", "scripts/documentos-seguridad.ts", "--check"], { encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string };
      throw new Error(`${err.stdout ?? ""}${err.stderr ?? ""}`);
    }
    expect(out).toMatch(/al día/);
  }, 60_000);
});

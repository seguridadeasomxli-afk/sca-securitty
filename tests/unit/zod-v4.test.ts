import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildCatalogSchema, fieldErrors } from "@/lib/catalogs/schema";
import { checklistSchema } from "@/lib/vehicles/schemas";
import { sealSchema } from "@/lib/cargo/schemas";
import type { FieldDef } from "@/lib/catalogs/types";

/** SEC-004: regresión de la actualización a Zod 4 (mensajes en español y semántica de esquemas). */
describe("validación tras actualizar a Zod 4", () => {
  it("campo ausente → «Campo obligatorio»; número inválido conserva su mensaje", () => {
    const fields = [
      { name: "name", label: "Nombre", type: "text", required: true },
      { name: "qty", label: "Cantidad", type: "number" },
    ] as FieldDef[];
    const r = buildCatalogSchema(fields).safeParse({ qty: "abc" });
    expect(r.success).toBe(false);
    const errs = fieldErrors(r.error!);
    expect(errs.name).toBe("Campo obligatorio");
    expect(errs.qty).toBe("Debe ser un número");
  });

  it("la lista de verificación acepta un subconjunto de puntos y rechaza claves desconocidas", () => {
    expect(checklistSchema.parse(undefined)).toEqual({});
    expect(checklistSchema.safeParse({ zz: true }).success).toBe(false);
  });

  it("los enums con mensaje propio lo muestran en español", () => {
    const r = sealSchema.shape.type.safeParse("NOPE");
    expect(r.error?.issues[0]?.message).toBe("Tipo de sello requerido.");
  });

  it("uuid estricto: acepta crypto.randomUUID() y rechaza texto arbitrario", () => {
    expect(z.string().uuid().safeParse(crypto.randomUUID()).success).toBe(true);
    expect(z.string().uuid().safeParse("not-a-uuid").success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { getCatalog } from "@/lib/catalogs/definitions";
import { saveCatalogRecord } from "@/lib/catalogs/service";
import { loadUser } from "./helpers";

/** SEC-004 (Prisma 7 + adaptador pg): un duplicado sigue dando mensaje claro con el campo. */
describe("duplicados con el adaptador pg", () => {
  it("catálogo: clave repetida → «Ya existe … en: Clave»", async () => {
    const admin = await loadUser("superadmin");
    const def = getCatalog("tipos-identificacion")!;
    const r = await saveCatalogRecord(def, admin, null, { code: "INE", name: "Duplicado de prueba", active: "on" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/Ya existe un registro con el mismo valor en: Clave/);
  });
});

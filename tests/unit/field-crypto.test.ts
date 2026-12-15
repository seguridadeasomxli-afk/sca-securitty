import { beforeEach, describe, expect, it } from "vitest";
import { resetKeyCache } from "@/lib/keys";
import { blindIndex, decryptField, encryptCompanions, encryptField, FIELD_PREFIX, isEncrypted } from "@/lib/security/field-crypto";
import { decryptResult, EncryptedFieldFilterError, transformArgs, transformData, transformWhere } from "@/lib/security/field-encryption";
import { maskTail } from "@/lib/mask";

/** Acceso anidado a los argumentos transformados en las aserciones. */
type Deep = { readonly [k: string]: Deep };

beforeEach(() => {
  process.env.AUTH_SECRET = "q8Zr2Lw9vN4xK7pT1sB6yH3mC5dF0gJaXe";
  process.env.ENCRYPTION_KEY = "3q2+7wZb1Xv9kLmN0pQrStUvWxYz1234AbCdEfGhIjI=";
  resetKeyCache();
});

describe("cifrado de campos por sobre (SEC-013)", () => {
  it("cifra y descifra; cada cifrado es distinto (DEK e IV aleatorios)", () => {
    const a = encryptField("idNumber", "GOMJ800101HBCRRN05");
    const b = encryptField("idNumber", "GOMJ800101HBCRRN05");
    expect(a.startsWith(FIELD_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain("GOMJ");
    expect(decryptField("idNumber", a)).toBe("GOMJ800101HBCRRN05");
  });

  it("ataque: alterar un byte del cifrado o de la llave envuelta → falla la autenticación", () => {
    const enc = encryptField("phone", "6861234567");
    const raw = Buffer.from(enc.slice(FIELD_PREFIX.length), "base64url");
    for (const pos of [20, raw.length - 1]) {
      const t = Buffer.from(raw);
      t[pos] = t[pos]! ^ 1;
      expect(() => decryptField("phone", FIELD_PREFIX + t.toString("base64url"))).toThrow();
    }
  });

  it("ataque: mover el valor cifrado a otra columna → no descifra (campo autenticado)", () => {
    const enc = encryptField("licenseNumber", "LFE12345678");
    expect(() => decryptField("idNumber", enc)).toThrow();
  });

  it("sin la llave maestra correcta no se descifra (respaldo robado)", () => {
    const enc = encryptField("idNumber", "ABC123");
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    resetKeyCache();
    expect(() => decryptField("idNumber", enc)).toThrow();
  });

  it("índice ciego: determinista, normaliza y no revela el valor", () => {
    expect(blindIndex("abc-123 ")).toBe(blindIndex("ABC123"));
    expect(blindIndex("ABC124")).not.toBe(blindIndex("ABC123"));
    expect(blindIndex("ABC123")).toMatch(/^[0-9a-f]{64}$/);
    expect(blindIndex("  -- ")).toBeNull();
  });

  it("enmascarado: solo los últimos 4", () => {
    expect(maskTail("GOMJ800101HBCRRN05")).toBe("••••••••RN05");
    expect(maskTail("123")).toBe("•••");
    expect(maskTail("ANON-x")).toBe("anonimizado");
    expect(maskTail(null)).toBe("");
  });
});

describe("extensión de Prisma: escrituras, filtros y lecturas", () => {
  it("cifra al crear y llena el índice ciego, también en relaciones anidadas", () => {
    const d = transformData("CargoAccess", {
      licenseNumber: "LFE999",
      driverPerson: { create: { fullName: "X", idNumber: "LFE999", driver: { create: { licenseNumber: "LFE999", licenseType: "B" } } } },
    }) as Deep;
    expect(isEncrypted(d.licenseNumber)).toBe(true);
    expect(d.licenseNumberHash).toBe(blindIndex("LFE999"));
    const p = d.driverPerson!.create!;
    expect(isEncrypted(p.idNumber)).toBe(true);
    expect(p.idNumberHash).toBe(blindIndex("LFE999"));
    expect(isEncrypted(p.driver!.create!.licenseNumber)).toBe(true);
    expect(p.fullName).toBe("X");
  });

  it("poner un campo en null borra también su índice", () => {
    expect(transformData("Person", { idNumber: null, phone: null })).toEqual({ idNumber: null, idNumberHash: null, phone: null });
  });

  it("filtros: igualdad, contains (exacto, D-S06), in y relaciones van al índice ciego", () => {
    const h = blindIndex("ABC123");
    expect(transformWhere("Person", { idNumber: "abc-123" })).toEqual({ idNumberHash: h });
    expect(transformWhere("Person", { idNumber: { contains: "ABC123", mode: "insensitive" } })).toEqual({ idNumberHash: { equals: h } });
    expect(transformWhere("Person", { OR: [{ fullName: { contains: "ana" } }, { idNumber: { equals: "ABC123" } }] })).toEqual({
      OR: [{ fullName: { contains: "ana" } }, { idNumberHash: { equals: h } }],
    });
    expect(transformWhere("Person", { driver: { licenseNumber: "ABC123" } })).toEqual({ driver: { licenseNumberHash: h } });
    expect(transformWhere("Company", { persons: { some: { idNumber: { in: ["ABC123"] } } } })).toEqual({ persons: { some: { idNumberHash: { in: [h] } } } });
  });

  it("filtrar por un campo cifrado sin índice (teléfono) falla en lugar de devolver basura", () => {
    expect(() => transformWhere("Person", { phone: "686" })).toThrow(EncryptedFieldFilterError);
  });

  it("upsert cifra create y update; los modelos sin campos cifrados no cambian", () => {
    const a = transformArgs("DriverProfile", "upsert", { where: { personId: "p" }, create: { personId: "p", licenseNumber: "L1" }, update: { licenseNumber: "L1" } }) as Deep;
    expect(isEncrypted(a.create!.licenseNumber) && isEncrypted(a.update!.licenseNumber)).toBe(true);
    const args = { where: { key: "x" } };
    expect(transformArgs("SystemSetting", "findFirst", args)).toBe(args);
  });

  it("descifra resultados a cualquier profundidad", () => {
    const row = { id: "r", idNumber: encryptField("idNumber", "ID-1"), person: { phone: encryptField("phone", "686"), driver: { licenseNumber: encryptField("licenseNumber", "L-1") } }, list: [{ idNumber: encryptField("idNumber", "ID-2") }] };
    expect(decryptResult(row)).toEqual({ id: "r", idNumber: "ID-1", person: { phone: "686", driver: { licenseNumber: "L-1" } }, list: [{ idNumber: "ID-2" }] });
  });

  it("acompañantes de carga: cifra la identificación dentro del JSON, idempotente", () => {
    const enc = encryptCompanions([{ fullName: "A", idNumber: "ABC123" }, { fullName: "B", idNumber: "" }]);
    expect(isEncrypted(enc[0]!.idNumber)).toBe(true);
    expect(enc[1]!.idNumber).toBe("");
    expect(encryptCompanions(enc)[0]!.idNumber).toBe(enc[0]!.idNumber);
    expect(decryptResult({ companions: enc })).toEqual({ companions: [{ fullName: "A", idNumber: "ABC123" }, { fullName: "B", idNumber: "" }] });
  });
});

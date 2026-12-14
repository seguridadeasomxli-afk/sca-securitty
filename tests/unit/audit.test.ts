import { describe, expect, it } from "vitest";
import { computeAuditHash, diff, redact } from "@/lib/audit-core";
import { decrypt, encrypt, stableStringify } from "@/lib/crypto";

const base = {
  at: new Date("2026-12-01T10:00:00.000Z"),
  userId: "u1",
  action: "UPDATE",
  entityType: "Company",
  entityId: "c1",
  before: { status: "ACTIVE", name: "X" },
  after: { status: "SUSPENDED", name: "X" },
  ip: "10.0.0.1",
  userAgent: "test",
  deviceId: null,
  prevHash: "abc",
};

describe("bitácora encadenada", () => {
  it("el hash es determinístico e independiente del orden de las llaves", () => {
    const reordered = { ...base, before: { name: "X", status: "ACTIVE" } };
    expect(computeAuditHash(base)).toBe(computeAuditHash(reordered));
    expect(computeAuditHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("cualquier alteración cambia el hash", () => {
    const h = computeAuditHash(base);
    expect(computeAuditHash({ ...base, after: { status: "ACTIVE", name: "X" } })).not.toBe(h);
    expect(computeAuditHash({ ...base, prevHash: "abd" })).not.toBe(h);
    expect(computeAuditHash({ ...base, at: new Date("2026-12-01T10:00:00.001Z") })).not.toBe(h);
  });

  it("oculta datos sensibles", () => {
    const r = redact({ username: "x", passwordHash: "$argon2id$...", nested: { totpSecret: "s" } }) as Record<string, unknown>;
    expect(r.passwordHash).toBe("[REDACTADO]");
    expect((r.nested as Record<string, unknown>).totpSecret).toBe("[REDACTADO]");
    expect(r.username).toBe("x");
  });

  it("registra solo los campos que cambiaron", () => {
    const d = diff({ a: 1, b: new Date("2026-01-01T00:00:00Z"), c: "x" }, { a: 2, b: new Date("2026-01-01T00:00:00Z"), c: "x" });
    expect(d).toEqual({ before: { a: 1 }, after: { a: 2 } });
  });

  it("JSON canónico", () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: null }], u: undefined })).toBe('{"a":[2,{"c":null,"d":1}],"b":1}');
  });
});

describe("cifrado de secretos", () => {
  it("cifra y descifra con AES-256-GCM", () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const c = encrypt("JBSWY3DPEHPK3PXP");
    expect(c.startsWith("v1:")).toBe(true);
    expect(c).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decrypt(c)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("detecta manipulación del texto cifrado", () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const [v, iv, tag, data] = encrypt("secreto").split(":");
    const tampered = [v, iv, tag, Buffer.from("otro-dato").toString("base64")].join(":");
    expect(() => decrypt(tampered)).toThrow();
    expect(data).toBeTruthy();
  });
});

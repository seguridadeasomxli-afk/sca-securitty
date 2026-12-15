import { sign, verify } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { auditSigningKeys, deriveKey, resetKeyCache } from "@/lib/keys";

beforeEach(() => {
  process.env.AUTH_SECRET = "q8Zr2Lw9vN4xK7pT1sB6yH3mC5dF0gJaXe";
  process.env.ENCRYPTION_KEY = "3q2+7wZb1Xv9kLmN0pQrStUvWxYz1234AbCdEfGhIjI=";
  resetKeyCache();
});

describe("llaves por propósito (SEC-025)", () => {
  it("cada propósito tiene una llave distinta de 32 bytes y distinta del secreto raíz", () => {
    const keys = (["evidence-url/v1", "task-token/v1", "field-hmac/v1", "field-kek/v1", "audit-signing/v1"] as const).map((p) => deriveKey(p).toString("hex"));
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toHaveLength(64);
    expect(keys).not.toContain(Buffer.from(process.env.ENCRYPTION_KEY!, "base64").toString("hex"));
  });
  it("es determinista y cambia si cambia el secreto raíz", () => {
    const a = deriveKey("field-hmac/v1").toString("hex");
    resetKeyCache();
    expect(deriveKey("field-hmac/v1").toString("hex")).toBe(a);
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    resetKeyCache();
    expect(deriveKey("field-hmac/v1").toString("hex")).not.toBe(a);
  });
  it("la llave de firma de la bitácora firma y verifica con Ed25519", () => {
    const { privateKey, publicKey } = auditSigningKeys();
    const sig = sign(null, Buffer.from("bitácora"), privateKey);
    expect(verify(null, Buffer.from("bitácora"), publicKey, sig)).toBe(true);
    expect(verify(null, Buffer.from("bitacora"), publicKey, sig)).toBe(false);
  });
});

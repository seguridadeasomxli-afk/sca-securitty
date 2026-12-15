import { beforeAll, describe, expect, it } from "vitest";
import { decrypt, encrypt } from "@/lib/crypto";

const parts = (p: string) => p.split(":") as [string, string, string, string];

beforeAll(() => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});

describe("crypto AES-256-GCM (SEC-024)", () => {
  it("cifra y descifra", () => {
    expect(decrypt(encrypt("JBSWY3DPEHPK3PXP"))).toBe("JBSWY3DPEHPK3PXP");
  });

  it("rechaza una etiqueta de autenticación truncada", () => {
    const [v, iv, tag, data] = parts(encrypt("secreto"));
    const short = Buffer.from(tag, "base64").subarray(0, 4).toString("base64");
    expect(() => decrypt([v, iv, short, data].join(":"))).toThrow();
  });

  it("rechaza un texto cifrado alterado", () => {
    const [v, iv, tag, data] = parts(encrypt("secreto"));
    const bytes = Buffer.from(data, "base64");
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    expect(() => decrypt([v, iv, tag, bytes.toString("base64")].join(":"))).toThrow();
  });
});

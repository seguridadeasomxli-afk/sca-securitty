import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { uniqueViolationTarget } from "@/lib/db-errors";

const err = (meta: Record<string, unknown>, code = "P2002") => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "7", meta });

/** SEC-004: Prisma 7 con adaptador pg cambió la forma de P2002; los mensajes de duplicado dependen de esto. */
describe("uniqueViolationTarget", () => {
  it("lee el índice del adaptador pg (Prisma 7)", () => {
    const e = err({ driverAdapterError: { cause: { kind: "UniqueConstraintViolation", constraint: { index: "driver_profiles_licenseNumberHash_key" } } } });
    expect(uniqueViolationTarget(e)).toContain("licenseNumber");
  });
  it("también acepta campos explícitos y el `target` anterior", () => {
    expect(uniqueViolationTarget(err({ driverAdapterError: { cause: { constraint: { fields: ["email"] } } } }))).toBe("email");
    expect(uniqueViolationTarget(err({ target: ["clientId"] }))).toBe("clientId");
  });
  it("otros errores → null", () => {
    expect(uniqueViolationTarget(err({}, "P2025"))).toBeNull();
    expect(uniqueViolationTarget(new Error("x"))).toBeNull();
  });
});

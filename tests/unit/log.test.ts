import { afterEach, describe, expect, it } from "vitest";
import { formatLog, maskText, redact, requestIdFrom, shortRef } from "@/lib/log";

/** SEC-016: bitácora JSON con enmascarado de datos personales y secretos. */
describe("enmascarado de textos", () => {
  it("correos, identificaciones y teléfonos", () => {
    expect(maskText("aviso a juan.perez@empresa.com.mx")).toBe("aviso a j***@e***.mx");
    expect(maskText("INE 1234567890123 tel 6865551234")).toBe("INE *********0123 tel ******1234");
    expect(maskText("folio 2026-12")).toBe("folio 2026-12"); // números cortos se conservan
  });

  it("tokens, JWT y data URLs", () => {
    expect(maskText("Authorization: Bearer abcdefghijklmnop")).toBe("Authorization: Bearer [token]");
    expect(maskText("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U")).toBe("jwt [jwt]");
    expect(maskText("foto data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==")).toBe("foto [data-url]");
    expect(maskText(`sid ${"A".repeat(43)}`)).toBe("sid [token]");
  });

  it("textos enormes se recortan", () => {
    expect(maskText("x".repeat(5000)).length).toBeLessThanOrEqual(2001);
  });
});

describe("redacción de objetos", () => {
  it("ataque: claves sensibles nunca llegan a la bitácora", () => {
    const out = redact({ password: "Demo2026!", totp: "123456", pin: "582047", idNumber: "ABCD123456", nested: { authorization: "Bearer x", cookie: "a=b", ok: 1 } }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/Demo2026|582047|ABCD123456|Bearer/);
    expect(out.password).toBe("[oculto]");
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
  });

  it("errores: nombre, mensaje y pila enmascarados; causa incluida", () => {
    const e = new Error("no se encontró a maria@example.com", { cause: new Error("INE 99887766554") });
    const out = redact(e) as Record<string, unknown>;
    expect(out.message).toBe("no se encontró a m***@e***.com");
    expect(JSON.stringify(out.cause)).toContain("*******6554");
    expect(String(out.stack)).not.toContain("maria@example.com");
  });

  it("profundidad y arreglos acotados", () => {
    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 10; i++) deep = { d: deep };
    expect(JSON.stringify(redact(deep))).toContain("[…]");
    expect((redact(Array.from({ length: 50 }, (_, i) => i)) as unknown[]).length).toBe(21);
  });
});

describe("formato y correlación", () => {
  const prev = process.env.SCA_LOG_FORMAT;
  afterEach(() => {
    process.env.SCA_LOG_FORMAT = prev;
  });

  it("una línea JSON con hora, nivel, evento e ID de correlación", () => {
    process.env.SCA_LOG_FORMAT = "json";
    const line = formatLog("error", "action.unexpected", { requestId: "req-12345678", err: new Error("x") }, new Date("2026-12-16T10:00:00Z"));
    const j = JSON.parse(line);
    expect(j).toMatchObject({ ts: "2026-12-16T10:00:00.000Z", level: "error", event: "action.unexpected", requestId: "req-12345678" });
    expect(line.includes("\n")).toBe(false);
  });

  it("ataque: un ID entrante con saltos de línea o muy largo se reemplaza", () => {
    expect(requestIdFrom("abc\n{\"level\":\"info\"}")).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestIdFrom("x".repeat(100))).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestIdFrom("lb-req.0001")).toBe("lb-req.0001");
    expect(shortRef("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")).toBe("1b9d6bcd");
  });
});

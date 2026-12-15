import { resetKeyCache } from "@/lib/keys";
import { describe, expect, it } from "vitest";
import { isValidTaskToken, taskToken } from "@/lib/tasks";

describe("token de tareas internas", () => {
  it("valida solo el token derivado del secreto", async () => {
    process.env.AUTH_SECRET = "secreto-de-prueba";
    resetKeyCache();
    const t = await taskToken();
    expect(await isValidTaskToken(t)).toBe(true);
    expect(await isValidTaskToken(t.slice(0, -1) + (t.endsWith("a") ? "b" : "a"))).toBe(false);
    expect(await isValidTaskToken(null)).toBe(false);
    process.env.AUTH_SECRET = "otro";
    resetKeyCache(); // las llaves derivadas se calculan una vez por proceso
    expect(await isValidTaskToken(t)).toBe(false);
  });
});

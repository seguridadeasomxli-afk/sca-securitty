import { describe, expect, it } from "vitest";
import { capturedAtError, clampExitTime, OFFLINE_MAX_AGE_HOURS } from "@/lib/offline/rules";

describe("reglas de la cola sin conexión", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("acepta capturas recientes y tolera 5 min de reloj adelantado", () => {
    expect(capturedAtError(new Date("2026-12-15T11:00:00Z"), now)).toBeNull();
    expect(capturedAtError(new Date("2026-12-15T12:04:00Z"), now)).toBeNull();
  });
  it("rechaza relojes adelantados, fechas inválidas y capturas muy antiguas", () => {
    expect(capturedAtError(new Date("2026-12-15T12:10:00Z"), now)).toMatch(/adelantada/);
    expect(capturedAtError(new Date("x"), now)).toMatch(/inválida/);
    expect(capturedAtError(new Date(now.getTime() - (OFFLINE_MAX_AGE_HOURS + 1) * 3_600_000), now)).toMatch(/sin sincronizar/);
  });
  it("la salida no queda antes de la entrada", () => {
    const entry = new Date("2026-12-15T10:00:00Z");
    expect(clampExitTime(new Date("2026-12-15T09:00:00Z"), entry)).toEqual(entry);
    expect(clampExitTime(new Date("2026-12-15T11:00:00Z"), entry).toISOString()).toBe("2026-12-15T11:00:00.000Z");
  });
});

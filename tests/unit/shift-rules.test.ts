import { describe, expect, it } from "vitest";
import { handoverPeriodStart, inShift, shiftForHandover, toMinutes } from "@/lib/shift/rules";

const shifts = [
  { id: "a", name: "Matutino", startTime: "06:00", endTime: "14:00" },
  { id: "b", name: "Vespertino", startTime: "14:00", endTime: "22:00" },
  { id: "c", name: "Nocturno", startTime: "22:00", endTime: "06:00" },
];

describe("turnos", () => {
  it("convierte HH:MM a minutos", () => {
    expect(toMinutes("06:30")).toBe(390);
    expect(toMinutes("00:00")).toBe(0);
  });

  it("detecta turnos que cruzan medianoche", () => {
    expect(inShift(shifts[2]!, toMinutes("23:00"))).toBe(true);
    expect(inShift(shifts[2]!, toMinutes("05:59"))).toBe(true);
    expect(inShift(shifts[2]!, toMinutes("06:00"))).toBe(false);
    expect(inShift({ startTime: "00:00", endTime: "00:00" }, 700)).toBe(true);
  });

  it("asigna la entrega al turno que termina (margen de 30 min)", () => {
    expect(shiftForHandover(shifts, toMinutes("14:10"))?.name).toBe("Matutino");
    expect(shiftForHandover(shifts, toMinutes("06:05"))?.name).toBe("Nocturno");
    expect(shiftForHandover(shifts, toMinutes("10:00"))?.name).toBe("Matutino");
    expect(shiftForHandover(shifts, toMinutes("14:45"))?.name).toBe("Vespertino");
    expect(shiftForHandover([], 100)).toBeNull();
  });

  it("el periodo inicia en la última entrega, con tope de 12 h", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(handoverPeriodStart(null, now).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(handoverPeriodStart(new Date("2026-12-14T08:00:00Z"), now).toISOString()).toBe("2026-12-14T08:00:00.000Z");
    expect(handoverPeriodStart(new Date("2026-12-12T08:00:00Z"), now).toISOString()).toBe("2026-12-14T00:00:00.000Z");
  });
});

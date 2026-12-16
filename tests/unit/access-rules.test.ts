import { describe, expect, it } from "vitest";
import {
  classifyScan,
  decideEntry,
  isOutsideHours,
  matchRestricted,
  normalizeCode,
  normalizeName,
  pickOverstayRule,
  stayLevel,
  type RestrictedRow,
} from "@/lib/access/rules";

const base: Omit<RestrictedRow, "id" | "targetType"> = {
  siteId: null,
  personId: null,
  companyId: null,
  fullName: null,
  idNumber: null,
  rfc: null,
  reason: "Robo",
  level: "BLOCK",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validUntil: null,
};
const now = new Date("2026-12-14T18:00:00Z");

describe("normalización", () => {
  it("ignora acentos, mayúsculas y espacios", () => {
    expect(normalizeName("  José  Pérez   Núñez ")).toBe("JOSE PEREZ NUNEZ");
    expect(normalizeCode("abc-123 45")).toBe("ABC12345");
  });
});

describe("lista restringida", () => {
  const rows: RestrictedRow[] = [
    { ...base, id: "r1", targetType: "PERSON", idNumber: "INE123456" },
    { ...base, id: "r2", targetType: "PERSON", fullName: "Juan Pérez López", level: "REQUIRES_SUPERVISOR" },
    { ...base, id: "r3", targetType: "COMPANY", rfc: "ABC010101AB1", level: "REQUIRES_SUPERVISOR" },
    { ...base, id: "r4", targetType: "PERSON", idNumber: "OTRO999", siteId: "site_tij" },
    { ...base, id: "r5", targetType: "PERSON", idNumber: "VENCIDO1", validUntil: new Date("2026-06-01T00:00:00Z") },
    { ...base, id: "r6", targetType: "PERSON", idNumber: "BAJA1", deletedAt: new Date("2026-02-01T00:00:00Z") },
  ];

  it("coincide por identificación sin importar formato", () => {
    const m = matchRestricted(rows, { siteId: "site_mxl", idNumber: "ine-123456" }, now);
    expect(m.map((x) => x.entryId)).toEqual(["r1"]);
    expect(m[0]!.matchedBy).toBe("identificación");
  });

  it("coincide por nombre sin acentos", () => {
    const m = matchRestricted(rows, { siteId: "site_mxl", fullName: "JUAN PEREZ LOPEZ" }, now);
    expect(m.map((x) => x.entryId)).toEqual(["r2"]);
  });

  it("coincide por RFC de la empresa", () => {
    const m = matchRestricted(rows, { siteId: "site_mxl", fullName: "Otra Persona", companyRfc: "abc010101ab1" }, now);
    expect(m.map((x) => x.entryId)).toEqual(["r3"]);
  });

  it("respeta sitio, vigencia y baja lógica", () => {
    expect(matchRestricted(rows, { siteId: "site_mxl", idNumber: "OTRO999" }, now)).toHaveLength(0);
    expect(matchRestricted(rows, { siteId: "site_tij", idNumber: "OTRO999" }, now)).toHaveLength(1);
    expect(matchRestricted(rows, { siteId: "site_mxl", idNumber: "VENCIDO1" }, now)).toHaveLength(0);
    expect(matchRestricted(rows, { siteId: "site_mxl", idNumber: "BAJA1" }, now)).toHaveLength(0);
  });
});

describe("decisión de ingreso", () => {
  const clean = { restricted: [], expired: [], companySuspended: false };
  it("permite sin hallazgos", () => {
    expect(decideEntry(clean, false).kind).toBe("allow");
  });
  it("bloqueo total niega incluso con supervisor", () => {
    const s = { ...clean, restricted: [{ entryId: "r1", level: "BLOCK" as const, reason: "Robo", matchedBy: "identificación" as const }] };
    expect(decideEntry(s, true).kind).toBe("deny");
  });
  it("requiere supervisor por lista restringida o documentos vencidos", () => {
    const s1 = { ...clean, restricted: [{ entryId: "r2", level: "REQUIRES_SUPERVISOR" as const, reason: "x", matchedBy: "nombre" as const }] };
    const s2 = { ...clean, expired: [{ label: "REPSE (empresa)", expiredAt: now }] };
    const s3 = { ...clean, companySuspended: true };
    for (const s of [s1, s2, s3]) {
      expect(decideEntry(s, false).kind).toBe("needs_supervisor");
      expect(decideEntry(s, true).kind).toBe("allow");
    }
  });
});

describe("horario permitido", () => {
  it("horario normal", () => {
    const h = { start: "05:00", end: "23:30" };
    expect(isOutsideHours("04:59", h)).toBe(true);
    expect(isOutsideHours("05:00", h)).toBe(false);
    expect(isOutsideHours("23:29", h)).toBe(false);
    expect(isOutsideHours("23:30", h)).toBe(true);
  });
  it("horario que cruza medianoche", () => {
    const h = { start: "22:00", end: "06:00" };
    expect(isOutsideHours("23:00", h)).toBe(false);
    expect(isOutsideHours("03:00", h)).toBe(false);
    expect(isOutsideHours("12:00", h)).toBe(true);
  });
  it("sin horario no alerta", () => {
    expect(isOutsideHours("03:00", null)).toBe(false);
  });
});

describe("permanencia", () => {
  const rules = [
    { siteId: null, personType: null, warnMinutes: 600, limitMinutes: 720 },
    { siteId: null, personType: "VISITOR", warnMinutes: 180, limitMinutes: 240 },
    { siteId: "site_mxl", personType: "VISITOR", warnMinutes: 60, limitMinutes: 90 },
  ];
  it("elige la regla más específica", () => {
    expect(pickOverstayRule(rules, "site_mxl", "VISITOR")?.limitMinutes).toBe(90);
    expect(pickOverstayRule(rules, "site_tij", "VISITOR")?.limitMinutes).toBe(240);
    expect(pickOverstayRule(rules, "site_tij", "SUPPLIER")?.limitMinutes).toBe(720);
  });
  it("semáforo", () => {
    const r = { warnMinutes: 180, limitMinutes: 240 };
    expect(stayLevel(10, r)).toBe("ok");
    expect(stayLevel(180, r)).toBe("warn");
    expect(stayLevel(240, r)).toBe("over");
    expect(stayLevel(9999, null)).toBe("ok");
  });
});

describe("escaneo", () => {
  it("reconoce QR de cita", () => {
    expect(classifyScan("SCA-VISITA:0123456789abcdef0123456789abcdef")).toEqual({ kind: "visit", token: "0123456789abcdef0123456789abcdef", sig: null });
    expect(classifyScan("https://sca.example.mx/v/0123456789abcdef0123")).toEqual({ kind: "visit", token: "0123456789abcdef0123", sig: null });
  });
  it("cualquier otro valor es un código", () => {
    expect(classifyScan("SCA-VISITA:0123456789abcdef0123456789abcdef.AAAAAAAAAAAAAAAAAAAAAA")).toEqual({ kind: "visit", token: "0123456789abcdef0123456789abcdef", sig: "AAAAAAAAAAAAAAAAAAAAAA" });
    expect(classifyScan("SCA-GAFETE:emp_1.2.AAAAAAAAAAAAAAAAAAAAAA").kind).toBe("code");
    expect(classifyScan(" EMP-1001-ABC123 ")).toEqual({ kind: "code", value: "EMP-1001-ABC123" });
  });
  it("toma el token después del último /v/ y rechaza basura alrededor", () => {
    expect(classifyScan("https://x/v/otra/v/0123456789abcdef0123")).toEqual({ kind: "visit", token: "0123456789abcdef0123", sig: null });
    expect(classifyScan("https://x/v/0123456789abcdef0123?x=1").kind).toBe("code");
    expect(classifyScan("XSCA-VISITA:0123456789abcdef0123").kind).toBe("code");
  });
  it("ataque: una lectura enorme no bloquea la caseta (ReDoS, SEC-019)", () => {
    const evil = "/v/".repeat(200_000) + "a".repeat(63) + "!";
    const t = performance.now();
    const r = classifyScan(evil);
    expect(performance.now() - t).toBeLessThan(50);
    expect(r.kind).toBe("code");
    expect(r.kind === "code" && r.value.length).toBe(512);
  });
});

import { diffAmendment } from "@/lib/access/amendment-rules";

describe("enmiendas (D-051)", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const cur = { entryAt: "2026-12-15T08:00:00.000Z", exitAt: "2026-12-15T10:00:00.000Z", badgeReturned: false, companySnapshot: "ACME", notes: null };
  it("detecta solo los campos que cambian", () => {
    const r = diffAmendment(cur, { exitAt: "2026-12-15T11:00:00.000Z", badgeReturned: true, companySnapshot: "ACME", entryAt: "2026-12-15T08:00:00Z" }, now);
    expect(r.error).toBeNull();
    expect(Object.keys(r.changes).sort()).toEqual(["badgeReturned", "exitAt"]);
  });
  it("rechaza sin cambios, salida antes de entrada o en el futuro", () => {
    expect(diffAmendment(cur, { companySnapshot: "ACME" }, now).error).toMatch(/No hay cambios/);
    expect(diffAmendment(cur, { exitAt: "2026-12-15T07:00:00Z" }, now).error).toMatch(/anterior/);
    expect(diffAmendment(cur, { exitAt: "2026-12-15T13:00:00Z" }, now).error).toMatch(/futuro/);
    expect(diffAmendment(cur, { exitAt: null }, now).error).toMatch(/conservar/);
  });
});

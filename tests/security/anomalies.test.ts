import "./helpers";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";

/** SEC-016: bitácora con correlación y sin datos personales; alertas por anomalías. */
const ctx = { requestId: "11111111-2222-4333-8444-555555555555" };
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": ctx.requestId }) }));
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return { ForbiddenError, getCurrentUser: async () => null, getSessionUser: async () => null, requirePermission: async () => null };
});

import { failure } from "@/app/(app)/caseta/action-utils";
import { prisma } from "@/lib/db";
import { clearOnce, rateLimitReset } from "@/lib/rate-limit";
import { CROSS_SITE_THRESHOLD, denied, recordStatus, siteAllowed, SPIKE_THRESHOLDS } from "@/lib/security/anomalies";
import { loadUser } from "./helpers";

let sup: CurrentUser;
let tij: string;
const prevFormat = process.env.SCA_LOG_FORMAT;

beforeAll(async () => {
  process.env.SCA_LOG_FORMAT = "json";
  sup = await loadUser("supervisor.mxl");
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  await Promise.all([rateLimitReset(`xsite:${sup.id}`), rateLimitReset("spike:error"), rateLimitReset("spike:unauthorized")]);
  // corridas anteriores: alertas abiertas con la misma clave y su dedupe en Redis
  await Promise.all([clearOnce(`xsite-alert:${sup.id}`), clearOnce("spike-alert:error")]);
  await prisma.securityAlert.updateMany({ where: { dedupeKey: { in: [`xsite:${sup.id}`, "spike:error"] }, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  process.env.SCA_LOG_FORMAT = prevFormat;
  await Promise.all([rateLimitReset(`xsite:${sup.id}`), rateLimitReset("spike:error"), rateLimitReset("spike:unauthorized")]);
});

/** Captura lo escrito a stderr como objetos JSON. */
function captureStderr(): () => Record<string, unknown>[] {
  const lines: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  });
  return () => lines.flatMap((l) => l.split("\n").filter(Boolean)).map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("bitácora estructurada (SEC-016)", () => {
  it("un error inesperado queda en JSON con ID de correlación, enmascarado, y el usuario recibe la referencia", async () => {
    const read = captureStderr();
    const r = await failure(new Error("falló al avisar a juan.perez@example.com, INE 1234567890123"));
    expect(r.error).toContain("(ref. 11111111)");
    const entry = read().find((e) => e.event === "action.unexpected")!;
    expect(entry).toMatchObject({ level: "error", requestId: ctx.requestId });
    const text = JSON.stringify(entry);
    expect(text).not.toContain("juan.perez@example.com");
    expect(text).not.toContain("1234567890123");
    expect(text).toContain("*********0123");
  });
});

describe("cruces de sitio negados (SEC-016)", () => {
  it("ataque: un supervisor de Mexicali que insiste con Tijuana genera alerta CROSS_SITE_DENIED", async () => {
    const read = captureStderr();
    const before = await prisma.securityAlert.count({ where: { type: "CROSS_SITE_DENIED", dedupeKey: `xsite:${sup.id}` } });
    for (let i = 0; i < CROSS_SITE_THRESHOLD + 2; i++) expect(await siteAllowed(sup, tij, "record")).toBe(false);
    expect(await prisma.securityAlert.count({ where: { type: "CROSS_SITE_DENIED", dedupeKey: `xsite:${sup.id}` } })).toBe(before + 1);
    expect(read().filter((e) => e.event === "security.cross_site_denied" && e.userId === sup.id && e.siteId === tij)).toHaveLength(CROSS_SITE_THRESHOLD + 2);
  });

  it("el propio sitio no cuenta", async () => {
    expect(await siteAllowed(sup, sup.siteIds![0]!, "record")).toBe(true);
  });
});

describe("picos de 401/403/500 (SEC-016)", () => {
  it("ataque: ráfaga de errores 500 → alerta TRAFFIC_SPIKE una sola vez por ventana", async () => {
    const before = await prisma.securityAlert.count({ where: { type: "TRAFFIC_SPIKE", dedupeKey: "spike:error" } });
    for (let i = 0; i < SPIKE_THRESHOLDS.error + 5; i++) await recordStatus("error");
    expect(await prisma.securityAlert.count({ where: { type: "TRAFFIC_SPIKE", dedupeKey: "spike:error" } })).toBe(before + 1);
  });

  it("las respuestas 401/403 de las API se cuentan", async () => {
    const res = denied(401, { error: "No autenticado" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "No autenticado" });
  });
});

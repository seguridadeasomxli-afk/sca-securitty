import "./helpers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { PrismaClient } from "@prisma/client";
import type { CurrentUser } from "@/lib/auth/session";

/** SEC-027: cuotas por usuario, límites de cuerpo y tiempo máximo de consulta. */
const current: { user: CurrentUser | null } = { user: null };
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return { ForbiddenError, getCurrentUser: async () => current.user, getSessionUser: async () => current.user, requirePermission: async () => current.user };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { prisma } from "@/lib/db";
import { pgAdapter } from "@/lib/prisma-adapter";
import { rateLimitReset } from "@/lib/rate-limit";
import { enforceQuota, QUOTAS, QuotaError, quotaResponse, readBodyLimited } from "@/lib/security/limits";
import { EvidenceError, storeEvidence } from "@/lib/storage";
import { loadUser, PNG } from "./helpers";

let guard: CurrentUser;
const keys: string[] = [];
const subject = (s: string) => {
  const id = `${s}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return id;
};
async function exhaust(who: string, name: keyof typeof QUOTAS) {
  keys.push(`quota:${name}:${who}`);
  await rateLimitReset(`quota:${name}:${who}`); // otras pruebas también consumen esta cuota
  for (let i = 0; i < QUOTAS[name].limit; i++) await enforceQuota(who, name);
}

beforeAll(async () => {
  guard = await loadUser("guardia.mxl1");
});

afterAll(async () => {
  await Promise.all(keys.map((k) => rateLimitReset(k)));
});

describe("cuotas por usuario (SEC-027)", () => {
  it("al agotar la cuota se rechaza con tiempo de espera", async () => {
    const who = subject("u");
    await exhaust(who, "search");
    const err = await enforceQuota(who, "search").catch((e) => e);
    expect(err).toBeInstanceOf(QuotaError);
    expect((err as QuotaError).retryAfterSeconds).toBeGreaterThan(0);
    expect((err as QuotaError).message).toMatch(/Demasiadas solicitudes/);
    // la cuota de otro usuario no se ve afectada
    await expect(enforceQuota(subject("otro"), "search")).resolves.toBeUndefined();
  });

  it("ataque: búsqueda masiva desde la caseta se frena en la acción", async () => {
    current.user = guard;
    await exhaust(guard.id, "search");
    const { resolveScanAction } = await import("@/app/(app)/caseta/actions");
    const r = await resolveScanAction(guard.checkpointIds[0] ?? "x", "ABC123");
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Demasiadas solicitudes/) });
    await rateLimitReset(`quota:search:${guard.id}`);
  });

  it("ataque: exportación masiva → 429 con Retry-After y alerta MASS_EXPORT", async () => {
    const who = subject("exp");
    await exhaust(who, "export");
    const res = await quotaResponse(who, "export");
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await prisma.securityAlert.count({ where: { type: "MASS_EXPORT", dedupeKey: `quota:export:${who}` } })).toBe(1);
    await quotaResponse(who, "export"); // no duplica la alerta
    expect(await prisma.securityAlert.count({ where: { type: "MASS_EXPORT", dedupeKey: `quota:export:${who}` } })).toBe(1);
  });

  it("ataque: subir fotos sin parar agota la cuota de evidencias", async () => {
    const admin = await loadUser("superadmin");
    await exhaust(admin.id, "upload");
    await expect(
      prisma.$transaction((tx) => storeEvidence(tx, { kind: "PERSON_PHOTO", entityType: "Test", entityId: "sec027", dataUrl: PNG, uploadedById: admin.id, siteCode: "MXL" })),
    ).rejects.toBeInstanceOf(EvidenceError);
    await rateLimitReset(`quota:upload:${admin.id}`);
  });
});

describe("límite de cuerpo (SEC-027)", () => {
  const stream = (bytes: number) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (let sent = 0; sent < bytes; sent += 16384) c.enqueue(new Uint8Array(Math.min(16384, bytes - sent)).fill(65));
        c.close();
      },
    });

  it("ataque: cuerpo sin Content-Length mayor al límite se corta", async () => {
    const req = new Request("http://localhost/api/x", { method: "POST", body: stream(200_000), duplex: "half" } as RequestInit);
    expect(await readBodyLimited(req, 64 * 1024)).toBeNull();
  });

  it("ataque: Content-Length declarado mayor se rechaza sin leer", async () => {
    const req = new Request("http://localhost/api/x", { method: "POST", body: "x", headers: { "content-length": "99999999" } });
    expect(await readBodyLimited(req, 1024)).toBeNull();
  });

  it("dentro del límite devuelve el texto", async () => {
    const req = new Request("http://localhost/api/x", { method: "POST", body: stream(1000), duplex: "half" } as RequestInit);
    expect((await readBodyLimited(req, 4096))?.length).toBe(1000);
  });
});

describe("tiempo máximo de consulta (SEC-027)", () => {
  it("la conexión de la app tiene statement_timeout", async () => {
    const [row] = await prisma.$queryRaw<{ statement_timeout: string }[]>`SHOW statement_timeout`;
    expect(row!.statement_timeout).toBe("30s");
  });

  it("ataque: una consulta lenta se cancela", async () => {
    const quick = new PrismaClient({ adapter: pgAdapter(process.env.DATABASE_URL, { statement_timeout: 300 }) });
    try {
      await expect(quick.$queryRaw`SELECT pg_sleep(2)`).rejects.toThrow(/statement timeout|cancel/i);
    } finally {
      await quick.$disconnect();
    }
  });

  it("el rol sca_app lo trae aunque el cliente no lo fije", async () => {
    const u = new URL(process.env.DATABASE_URL!);
    u.searchParams.delete("schema");
    const c = new pg.Client({ connectionString: u.toString() });
    await c.connect();
    try {
      const r = await c.query("SELECT current_user, current_setting('statement_timeout') AS st, current_setting('idle_in_transaction_session_timeout') AS idle");
      expect(r.rows[0]).toMatchObject({ current_user: "sca_app", st: "30s", idle: "1min" });
    } finally {
      await c.end();
    }
  });
});

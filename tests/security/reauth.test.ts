import "./helpers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";

/** SEC-021: acciones sensibles exigen identidad confirmada en los últimos 15 minutos. */
const current: { user: CurrentUser | null; referer: string } = { user: null, referer: "http://localhost:3000/admin/privacidad?q=x" };

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ referer: current.referer, host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return {
    ForbiddenError,
    getCurrentUser: async () => current.user,
    getSessionUser: async () => current.user,
    requireSessionUser: async () => current.user,
    requirePermission: async () => current.user,
  };
});

import { NextRequest } from "next/server";
import { clearFailures } from "@/lib/rate-limit";
import { confirmUrl, hasRecentAuth, reauthenticate, REAUTH_WINDOW_MS, safeNext } from "@/lib/auth/reauth";
import { createSession, validateSession } from "@/lib/auth/sessions";
import { prisma } from "@/lib/db";
import { demoTotp } from "../integration/helpers";
import { loadUser } from "./helpers";

const ADMIN = "superadmin";
let admin: CurrentUser;
const sids: string[] = [];

async function freshSession(reauthAgoMs = 0): Promise<CurrentUser> {
  const { sid } = await createSession({ userId: admin.id, idleMinutes: 30, ip: "192.0.2.90", userAgent: "vitest", mfaMethod: "totp" });
  sids.push(sid);
  const reauthAt = new Date(Date.now() - reauthAgoMs);
  await prisma.userSession.update({ where: { id: sid }, data: { reauthAt } });
  return { ...admin, sid, reauthAt };
}

/** URL de destino de un `redirect()` de Next (lanza un error con `digest`). */
async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2]!;
    throw e;
  }
  throw new Error("no redirigió");
}

beforeAll(async () => {
  admin = await loadUser(ADMIN);
});

afterAll(async () => {
  await prisma.userSession.deleteMany({ where: { id: { in: sids } } });
  await clearFailures(`reauth:${admin.id}`);
});

describe("ventana y destinos (SEC-021)", () => {
  it("la identidad vale 15 minutos", () => {
    const now = Date.now();
    expect(hasRecentAuth({ reauthAt: new Date(now - 60_000) }, now)).toBe(true);
    expect(hasRecentAuth({ reauthAt: new Date(now - REAUTH_WINDOW_MS - 1) }, now)).toBe(false);
    expect(hasRecentAuth({ reauthAt: null }, now)).toBe(false);
  });

  it("ataque: redirección abierta con next externo se neutraliza", () => {
    for (const evil of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) expect(safeNext(evil)).toBe("/");
    expect(safeNext("/admin/roles")).toBe("/admin/roles");
    expect(confirmUrl("//evil.example", "https://evil.example")).toBe("/seguridad/confirmar?next=%2F&volver=%2F");
  });
});

describe("acciones sensibles con sesión vieja (SEC-021)", () => {
  it("ataque: con una sesión robada de hace 1 h no se puede anonimizar; se pide confirmar", async () => {
    current.user = await freshSession(60 * 60_000);
    const { anonymizeAction } = await import("@/app/(app)/admin/privacidad/actions");
    const fd = new FormData();
    fd.set("id", "00000000-0000-0000-0000-000000000000");
    fd.set("reason", "Solicitud ARCO folio 123");
    fd.set("confirm", "on");
    const to = await redirectOf(anonymizeAction(fd));
    expect(to).toBe("/seguridad/confirmar?next=%2Fadmin%2Fprivacidad%3Fq%3Dx");
  });

  it("ataque: liberación remota de sellos pide confirmar aunque la acción atrape errores", async () => {
    current.user = await freshSession(60 * 60_000);
    current.referer = "http://localhost:3000/alertas/abc";
    const { releaseCargoAction } = await import("@/app/(app)/alertas/actions");
    const to = await redirectOf(releaseCargoAction({ alertId: "00000000-0000-0000-0000-000000000000", justification: "Liberación de prueba con justificación" }));
    expect(to.startsWith("/seguridad/confirmar?next=%2Falertas%2Fabc")).toBe(true);
  });

  it("con identidad reciente la acción procede (falla por el id inexistente, no por reautenticación)", async () => {
    current.user = await freshSession(0);
    const { releaseCargoAction } = await import("@/app/(app)/alertas/actions");
    const r = await releaseCargoAction({ alertId: "00000000-0000-0000-0000-000000000000", justification: "Liberación de prueba con justificación" });
    expect(r.ok).toBe(false);
  });

  it("ataque: exportación masiva con sesión vieja redirige (303) a confirmar, sin archivo", async () => {
    current.user = await freshSession(60 * 60_000);
    const { GET } = await import("@/app/api/auditoria/exportar/route");
    const res = await GET(new NextRequest("http://localhost:3000/api/auditoria/exportar?desde=2026-01-01&hasta=2026-01-02", { headers: { referer: "http://localhost:3000/admin/auditoria" } }));
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/seguridad/confirmar");
    expect(loc.searchParams.get("next")).toBe("/api/auditoria/exportar?desde=2026-01-01&hasta=2026-01-02");
    expect(loc.searchParams.get("volver")).toBe("/admin/auditoria");
    expect(res.headers.get("content-disposition")).toBeNull();
  });
});

describe("confirmar identidad (SEC-021)", () => {
  it("contraseña + TOTP renueva la ventana y queda auditado", async () => {
    const user = await freshSession(60 * 60_000);
    const r = await reauthenticate(user, { method: "password", password: "Demo2026!", code: await demoTotp(ADMIN) });
    expect(r).toEqual({ ok: true });
    const row = await prisma.userSession.findUniqueOrThrow({ where: { id: user.sid! } });
    expect(hasRecentAuth(row)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "REAUTH", entityId: user.sid! } })).toBe(1);
  });

  it("ataque: con la contraseña pero sin el segundo factor no se confirma", async () => {
    const user = await freshSession(60 * 60_000);
    const r = await reauthenticate(user, { method: "password", password: "Demo2026!" });
    expect(r.ok).toBe(false);
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: user.sid! } })).reauthAt!.getTime()).toBeLessThan(Date.now() - REAUTH_WINDOW_MS);
    await clearFailures(`reauth:${admin.id}`);
  });

  it("ataque: un código TOTP ya usado no se reutiliza", async () => {
    const user = await freshSession(60 * 60_000);
    const code = await demoTotp(ADMIN);
    expect((await reauthenticate(user, { method: "password", password: "Demo2026!", code })).ok).toBe(true);
    expect((await reauthenticate(user, { method: "password", password: "Demo2026!", code })).ok).toBe(false);
    await clearFailures(`reauth:${admin.id}`);
  });

  it("ataque: fuerza bruta — espera progresiva y, tras 6 fallos, sesión cerrada y alerta", async () => {
    const user = await freshSession(60 * 60_000);
    await clearFailures(`reauth:${admin.id}`);
    let now = Date.now();
    const bad = () => reauthenticate(user, { method: "password", password: "Incorrecta2026!", code: "000000" }, now);
    for (let i = 0; i < 3; i++) expect((await bad()).ok).toBe(false);
    expect(await bad()).toEqual({ ok: false, error: expect.stringMatching(/Demasiados intentos/) });
    let last: Awaited<ReturnType<typeof bad>> = { ok: true };
    for (let i = 0; i < 3; i++) {
      now += 10 * 60_000; // tras la espera exigida
      last = await bad();
    }
    expect(last).toMatchObject({ ok: false, revoked: true });
    expect(await validateSession(user.sid!, user.id)).toBe(false);
    expect((await prisma.userSession.findUniqueOrThrow({ where: { id: user.sid! } })).revokedReason).toBe("reauth_failed");
    expect(await prisma.securityAlert.count({ where: { dedupeKey: `reauth:${admin.id}` } })).toBeGreaterThan(0);
  });
});

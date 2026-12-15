import "./helpers";
import { randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifySupervisor } from "@/lib/access/service";
import { authenticateCredentials, LoginError } from "@/lib/auth/login";
import { consumeTotp, regenerateRecoveryCodes, relyingParty, webauthnLoginOptions, webauthnRegister, webauthnRegistrationOptions } from "@/lib/auth/mfa";
import { currentTotp } from "@/lib/auth/totp";
import { prisma } from "@/lib/db";
import { clearFailures } from "@/lib/rate-limit";
import { DEMO_TOTP_SECRET } from "../../prisma/seed/demo-credentials";
import { loadUser } from "./helpers";
import { SoftAuthenticator } from "./soft-authenticator";

/** SEC-007: segundo factor obligatorio, sin repetición, resistente a phishing. */
const PASSWORD = "Demo2026!";
const USER = "auditor"; // rol AUDITOR: MFA obligatorio, inscrito con el TOTP de demo
const ip = `203.0.113.${randomInt(1, 254)}`; // TEST-NET-3
let userId = "";

const headers = () => new Headers({ "x-forwarded-for": ip, "user-agent": "vitest-security" });

async function login(fields: Record<string, string>, username = USER): Promise<string> {
  try {
    await authenticateCredentials({ username, password: PASSWORD, ...fields }, headers());
    return "ok";
  } catch (err) {
    if (err instanceof LoginError) return err.methods.length ? `${err.code}:${err.methods.join(",")}` : err.code;
    throw err;
  }
}

async function resetCounters() {
  await Promise.all([clearFailures(`login:pair:${ip}:${USER}`), clearFailures(`login:user:${USER}`), clearFailures(`login:ip:${ip}`)]);
}

beforeAll(async () => {
  userId = (await prisma.user.findUniqueOrThrow({ where: { username: USER } })).id;
  await prisma.user.update({ where: { id: userId }, data: { totpLastStep: null } });
  await resetCounters();
});

afterAll(async () => {
  await prisma.webAuthnCredential.deleteMany({ where: { userId } });
  await prisma.mfaRecoveryCode.deleteMany({ where: { userId } });
  await prisma.user.update({ where: { id: userId }, data: { totpLastStep: null } });
  await resetCounters();
});

describe("TOTP (SEC-007)", () => {
  it("la contraseña correcta sola no basta: pide segundo factor", async () => {
    expect(await login({})).toBe("mfa_required:totp");
  });

  it("un código ya usado no se acepta otra vez (anti-repetición)", async () => {
    const code = currentTotp(DEMO_TOTP_SECRET);
    expect(await login({ totp: code })).toBe("ok");
    expect(await login({ totp: code })).toBe("mfa_invalid");
    await resetCounters();
  });

  it("dos peticiones simultáneas con el mismo código: solo una pasa", async () => {
    await prisma.user.update({ where: { id: userId }, data: { totpLastStep: null } });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const code = currentTotp(DEMO_TOTP_SECRET);
    const results = await Promise.all(Array.from({ length: 5 }, () => consumeTotp(user, code)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("un código anterior a uno ya aceptado tampoco sirve", async () => {
    await prisma.user.update({ where: { id: userId }, data: { totpLastStep: null } });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const now = Date.now();
    expect(await consumeTotp(user, currentTotp(DEMO_TOTP_SECRET, now), now)).toBe(true);
    expect(await consumeTotp(user, currentTotp(DEMO_TOTP_SECRET, now - 30_000), now)).toBe(false);
  });

  it("códigos incorrectos cuentan como intentos fallidos", async () => {
    await resetCounters();
    for (let i = 0; i < 5; i++) expect(await login({ totp: "000000" === currentTotp(DEMO_TOTP_SECRET) ? "111111" : "000000" })).toBe("mfa_invalid");
    expect(await login({ totp: currentTotp(DEMO_TOTP_SECRET) })).toBe("rate_limited");
    await resetCounters();
  });
});

describe("códigos de recuperación", () => {
  it("sirven una sola vez y en BD solo queda su HMAC", async () => {
    const codes = await regenerateRecoveryCodes(userId);
    expect(codes).toHaveLength(10);
    const stored = await prisma.mfaRecoveryCode.findMany({ where: { userId } });
    expect(stored.some((r) => codes.includes(r.codeHash) || r.codeHash.includes(codes[0]!.replace("-", "")))).toBe(false);
    expect(await login({ recovery: codes[0]!.toLowerCase() })).toBe("ok");
    expect(await login({ recovery: codes[0]! })).toBe("mfa_invalid");
    await resetCounters();
    const used = await prisma.auditLog.findFirst({ where: { action: "MFA_RECOVERY_USED", entityId: userId }, orderBy: { at: "desc" } });
    expect(used).not.toBeNull();
  });
});

describe("passkeys (WebAuthn)", () => {
  const { rpID, origin } = relyingParty();
  const key = new SoftAuthenticator(rpID, origin);

  beforeAll(async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { options, challengeId } = await webauthnRegistrationOptions(user);
    expect(options.authenticatorSelection?.residentKey).toBe("required");
    await webauthnRegister(userId, challengeId, key.register(options.challenge) as never, "Llave de prueba");
  });

  it("las opciones de inicio de sesión no revelan credenciales de nadie", async () => {
    const { options } = await webauthnLoginOptions();
    expect(options.allowCredentials ?? []).toHaveLength(0);
  });

  it("una aserción válida entra; repetirla (mismo reto) no", async () => {
    const { options, challengeId } = await webauthnLoginOptions();
    const assertion = JSON.stringify(key.assert(options.challenge, userId));
    expect(await login({ webauthn: assertion, challengeId })).toBe("ok");
    expect(await login({ webauthn: assertion, challengeId })).toBe("mfa_invalid");
    await resetCounters();
  });

  it("phishing: una aserción firmada para otro origen se rechaza", async () => {
    const { options, challengeId } = await webauthnLoginOptions();
    const assertion = JSON.stringify(key.assert(options.challenge, userId, { origin: "https://sca-acceso.example.net" }));
    expect(await login({ webauthn: assertion, challengeId })).toBe("mfa_invalid");
    await resetCounters();
  });

  it("la passkey de un usuario no sirve como segundo factor de otro", async () => {
    const sup = await prisma.user.findUniqueOrThrow({ where: { username: "seguridad" } });
    const { options, challengeId } = await webauthnLoginOptions();
    const assertion = JSON.stringify(key.assert(options.challenge, sup.id));
    expect(await login({ webauthn: assertion, challengeId }, "seguridad")).toBe("mfa_invalid");
    await Promise.all([clearFailures(`login:pair:${ip}:seguridad`), clearFailures("login:user:seguridad")]);
    await resetCounters();
  });

  it("un reto de registro no se puede usar para iniciar sesión", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { options, challengeId } = await webauthnRegistrationOptions(user);
    const assertion = JSON.stringify(key.assert(options.challenge, userId));
    expect(await login({ webauthn: assertion, challengeId })).toBe("mfa_invalid");
    await resetCounters();
  });
});

describe("inscripción obligatoria por rol", () => {
  it("un rol que exige MFA sin factores queda limitado a inscribirse", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { username: "supervisor.ens" } });
    await prisma.user.update({ where: { id: before.id }, data: { totpEnabled: false } });
    try {
      const { loadUser: load } = await import("@/lib/auth/load-user");
      expect((await load(before.id))!.mfaPending).toBe(true);
    } finally {
      await prisma.user.update({ where: { id: before.id }, data: { totpEnabled: before.totpEnabled } });
    }
  });

  it("guardia y anfitrión no quedan bloqueados (guardia: tableta + PIN, D-S01)", async () => {
    const { loadUser: load } = await import("@/lib/auth/load-user");
    for (const username of ["guardia.mxl1", "anfitrion.mxl"]) {
      const u = await prisma.user.findUniqueOrThrow({ where: { username } });
      expect((await load(u.id))!.mfaPending).toBe(false);
    }
  });

  it("autorizar en caseta exige el TOTP del supervisor y no acepta repetirlo", async () => {
    const guard = await loadUser("guardia.mxl1");
    const site = guard.siteIds![0]!;
    await prisma.user.update({ where: { username: "supervisor.mxl" }, data: { totpLastStep: null } });
    await expect(verifySupervisor({ username: "supervisor.mxl", password: PASSWORD, justification: "Prueba de seguridad" }, site, guard.id)).rejects.toThrow();
    const code = currentTotp(DEMO_TOTP_SECRET);
    await expect(verifySupervisor({ username: "supervisor.mxl", password: PASSWORD, totp: code, justification: "Prueba de seguridad" }, site, guard.id)).resolves.toBeTruthy();
    await expect(verifySupervisor({ username: "supervisor.mxl", password: PASSWORD, totp: code, justification: "Prueba de seguridad" }, site, guard.id)).rejects.toThrow();
    await prisma.user.update({ where: { username: "supervisor.mxl" }, data: { totpLastStep: null } });
  });
});

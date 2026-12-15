import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createDeviceChallenge, deviceLoginMessage, signedRequestMessage } from "@/lib/auth/devices";

/**
 * Tableta de caseta simulada para pruebas: par ECDSA P-256 como el que genera WebCrypto en la
 * tableta (firma IEEE P1363).
 */
export class SoftDevice {
  readonly privateKey: KeyObject;
  readonly publicJwk: { kty: "EC"; crv: "P-256"; x: string; y: string };
  id = "";

  constructor() {
    const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    this.publicJwk = { kty: "EC", crv: "P-256", x: jwk.x!, y: jwk.y! };
  }

  /** Registra la tableta en la BD (equivale a lo que hace el supervisor). */
  async enroll(checkpointId: string, enrolledById: string): Promise<this> {
    const d = await prisma.device.create({
      data: {
        checkpointId,
        type: "TABLET",
        name: `Tableta de prueba ${Math.random().toString(36).slice(2, 7)}`,
        identifier: `TEST-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        publicKey: this.publicJwk as Prisma.InputJsonValue,
        enrolledAt: new Date(),
        enrolledById,
      },
    });
    this.id = d.id;
    return this;
  }

  signText(text: string): string {
    return sign("sha256", Buffer.from(text, "utf8"), { key: this.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  }

  /** Campos de inicio de sesión con un reto nuevo firmado. */
  async loginProof(deviceId = this.id): Promise<{ deviceId: string; deviceChallengeId: string; deviceSignature: string }> {
    const c = await createDeviceChallenge(deviceId);
    return { deviceId, deviceChallengeId: c.challengeId, deviceSignature: this.signText(deviceLoginMessage(deviceId, c.challengeId, c.challenge)) };
  }

  signedHeaders(body: string, opts: { ts?: number; path?: string } = {}): Record<string, string> {
    const ts = String(opts.ts ?? Date.now());
    return { "x-sca-device": this.id, "x-sca-ts": ts, "x-sca-signature": this.signText(signedRequestMessage(this.id, ts, "POST", opts.path ?? "/api/caseta/sync", body)) };
  }
}

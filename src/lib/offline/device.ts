"use client";
import { deviceLoginMessage, signedRequestMessage } from "./device-messages";

/**
 * Identidad de la tableta registrada en el navegador (SEC-005, D-S15).
 *
 * La llave privada ECDSA P-256 se genera con `extractable: false`: el navegador la guarda en
 * IndexedDB como CryptoKey, pero ningún script (ni uno inyectado) puede leer sus bytes para
 * llevársela a otro equipo; solo puede pedir firmas mientras corre en esta tableta.
 */
export interface StoredDevice {
  deviceId: string;
  name: string;
  checkpointName: string;
  privateKey: CryptoKey;
}

const DB = "sca-device";
const STORE = "kv";
const DEVICE_KEY = "device";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(r ? r.result : undefined);
    };
    t.onerror = () => reject(t.error);
  });
}

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export async function getStoredDevice(): Promise<StoredDevice | null> {
  if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle) return null;
  try {
    return ((await run<StoredDevice>("readonly", (s) => s.get(DEVICE_KEY) as IDBRequest<StoredDevice>)) as StoredDevice | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Par nuevo: la privada no es extraíble; la pública se exporta como JWK para el servidor. */
export async function generateDeviceKeys(): Promise<{ privateKey: CryptoKey; publicJwk: { kty: "EC"; crv: "P-256"; x: string; y: string } }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk: { kty: "EC", crv: "P-256", x: jwk.x!, y: jwk.y! } };
}

export async function saveDevice(d: StoredDevice): Promise<void> {
  await run("readwrite", (s) => s.put(d, DEVICE_KEY));
}

export async function forgetDevice(): Promise<void> {
  await run("readwrite", (s) => s.delete(DEVICE_KEY));
}

async function sign(privateKey: CryptoKey, text: string): Promise<string> {
  return b64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(text)));
}

/** Prueba de posesión para el inicio de sesión, o null si este navegador no es una tableta registrada. */
export async function deviceLoginProof(): Promise<{ deviceId: string; deviceChallengeId: string; deviceSignature: string } | null> {
  const d = await getStoredDevice();
  if (!d) return null;
  const res = await fetch("/api/caseta/dispositivo/reto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: d.deviceId }) });
  if (!res.ok) return null;
  const { challengeId, challenge } = (await res.json()) as { challengeId: string; challenge: string };
  return { deviceId: d.deviceId, deviceChallengeId: challengeId, deviceSignature: await sign(d.privateKey, deviceLoginMessage(d.deviceId, challengeId, challenge)) };
}

/** Encabezados de una petición firmada por la tableta. */
export async function signedHeaders(method: string, path: string, body: string): Promise<Record<string, string>> {
  const d = await getStoredDevice();
  if (!d) return {};
  const ts = String(Date.now());
  return { "x-sca-device": d.deviceId, "x-sca-ts": ts, "x-sca-signature": await sign(d.privateKey, signedRequestMessage(d.deviceId, ts, method, path, body)) };
}

// --- Llave de la cola cifrada (por usuario y tableta) -----------------------------------

const qk = (userId: string) => `queue-key:${userId}`;

export async function getQueueKey(userId: string): Promise<CryptoKey | null> {
  try {
    return ((await run<CryptoKey>("readonly", (s) => s.get(qk(userId)) as IDBRequest<CryptoKey>)) as CryptoKey | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Pide la llave al servidor y la guarda como CryptoKey AES-GCM no extraíble. */
export async function fetchQueueKey(userId: string): Promise<CryptoKey | null> {
  try {
    const res = await fetch("/api/caseta/llave-cola", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!res.ok) return null;
    const { key } = (await res.json()) as { key: string };
    const raw = fromB64url(key);
    const cryptoKey = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    raw.fill(0);
    await run("readwrite", (s) => s.put(cryptoKey, qk(userId)));
    return cryptoKey;
  } catch {
    return null;
  }
}

/** Borra las llaves de la cola (al cerrar sesión o al vencer): la cola queda ilegible. */
export async function purgeQueueKeys(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const keys = ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) ?? []).filter((k) => String(k).startsWith("queue-key:"));
    await run("readwrite", (s) => {
      for (const k of keys) s.delete(k);
    });
  } catch {
    /* sin IndexedDB */
  }
}

export { b64url, fromB64url };

"use client";
import type { OfflineKind } from "./rules";

import { b64url, fromB64url, getQueueKey, signedHeaders } from "./device";
import { queueItemAad } from "./device-messages";

/**
 * Cola de registros de caseta capturados sin conexión (IndexedDB, D-048). Cada elemento
 * lleva el clientId del registro: reenviarlo no duplica (el servidor es idempotente).
 *
 * SEC-022 (D-S15): el resumen y el payload (nombres, identificaciones, fotos) se guardan
 * cifrados con AES-GCM usando la llave no extraíble del usuario en esta tableta. Sin esa llave
 * (sesión cerrada o vencida) los elementos siguen ahí pero no se pueden leer.
 */
export interface QueueItem {
  id: string; // clientId del registro
  kind: OfflineKind;
  userId: string;
  userName: string;
  capturedAt: string;
  summary: string;
  payload: Record<string, unknown>;
  status: "pending" | "conflict";
  error?: string;
  attempts: number;
  /** true si no hay llave para descifrarlo en esta sesión. */
  locked?: boolean;
}

/** Forma guardada en IndexedDB. */
interface StoredItem {
  id: string;
  kind: OfflineKind;
  userId: string;
  userName: string;
  capturedAt: string;
  status: "pending" | "conflict";
  error?: string;
  attempts: number;
  iv: string;
  data: string; // AES-GCM({ summary, payload })
}

const DB = "sca-offline";
const STORE = "queue";
export const QUEUE_EVENT = "sca-queue-changed";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(r.result);
    };
    t.onerror = () => reject(t.error);
  });
}

const changed = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export class QueueUnavailableError extends Error {
  constructor() {
    super("Este equipo no es una tableta registrada (o la sesión no tiene llave de cifrado): sin conexión no se puede guardar el registro.");
    this.name = "QueueUnavailableError";
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function enqueue(item: Omit<QueueItem, "status" | "attempts" | "locked">): Promise<void> {
  const key = await getQueueKey(item.userId);
  if (!key) throw new QueueUnavailableError();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(queueItemAad(item)), tagLength: 128 },
    key,
    enc.encode(JSON.stringify({ summary: item.summary, payload: item.payload })),
  );
  const stored: StoredItem = {
    id: item.id,
    kind: item.kind,
    userId: item.userId,
    userName: item.userName,
    capturedAt: item.capturedAt,
    status: "pending",
    attempts: 0,
    iv: b64url(iv.buffer),
    data: b64url(ct),
  };
  await tx("readwrite", (s) => s.put(stored));
  changed();
}

async function decryptItem(s: StoredItem & { summary?: string; payload?: Record<string, unknown> }, keys: Map<string, CryptoKey | null>): Promise<QueueItem> {
  const base = { id: s.id, kind: s.kind, userId: s.userId, userName: s.userName, capturedAt: s.capturedAt, status: s.status, error: s.error, attempts: s.attempts };
  if (!s.data && s.payload) return { ...base, summary: s.summary ?? "", payload: s.payload }; // versión anterior sin cifrar
  if (!keys.has(s.userId)) keys.set(s.userId, await getQueueKey(s.userId));
  const key = keys.get(s.userId);
  if (key) {
    try {
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(s.iv), additionalData: enc.encode(queueItemAad(s)), tagLength: 128 }, key, fromB64url(s.data));
      const { summary, payload } = JSON.parse(dec.decode(pt)) as { summary: string; payload: Record<string, unknown> };
      return { ...base, summary, payload };
    } catch {
      /* llave de otra tableta/usuario o dato alterado */
    }
  }
  return { ...base, summary: `Registro cifrado de ${s.userName}`, payload: {}, locked: true };
}

export async function listQueue(): Promise<QueueItem[]> {
  const all = await tx<StoredItem[]>("readonly", (s) => s.getAll() as IDBRequest<StoredItem[]>);
  const keys = new Map<string, CryptoKey | null>();
  const items = await Promise.all(all.map((i) => decryptItem(i, keys)));
  return items.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

/** Cambia solo el estado de un elemento (el contenido cifrado no se toca). */
export async function updateItem(item: Pick<QueueItem, "id" | "status" | "error" | "attempts">): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    const st = t.objectStore(STORE);
    const g = st.get(item.id);
    g.onsuccess = () => {
      if (g.result) st.put({ ...g.result, status: item.status, error: item.error, attempts: item.attempts });
    };
    t.oncomplete = () => {
      db.close();
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
  changed();
}

export async function removeItem(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
  changed();
}

/** Error de red de una Server Action o fetch (no un error de negocio). */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return e instanceof TypeError || /fetch|network|load failed|conexi/i.test(msg);
}

export interface SyncReport {
  synced: number;
  conflicts: number;
  stopped?: "offline" | "auth" | "device";
}

let running: Promise<SyncReport> | null = null;

/** Envía los pendientes del usuario actual, en orden de captura. Una corrida a la vez. */
export function syncQueue(userId: string): Promise<SyncReport> {
  if (running) return running;
  running = (async () => {
    const report: SyncReport = { synced: 0, conflicts: 0 };
    for (const item of await listQueue()) {
      if (item.status !== "pending" || item.userId !== userId) continue;
      if (item.locked) {
        report.stopped = "auth";
        break;
      }
      let res: Response;
      try {
        // Firmada con la llave no extraíble de la tableta (SEC-022)
        const body = JSON.stringify({ kind: item.kind, userId: item.userId, capturedAt: item.capturedAt, payload: item.payload });
        res = await fetch("/api/caseta/sync", {
          method: "POST",
          headers: { "content-type": "application/json", ...(await signedHeaders("POST", "/api/caseta/sync", body)) },
          body,
        });
      } catch {
        report.stopped = "offline";
        break;
      }
      const body = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (res.status === 401) {
        report.stopped = "auth";
        break;
      }
      if (body.status === "device") {
        await updateItem({ ...item, attempts: item.attempts + 1, error: body.error });
        report.stopped = "device";
        break;
      }
      if (body.status === "ok") {
        await removeItem(item.id);
        report.synced++;
      } else if (body.status === "conflict") {
        await updateItem({ ...item, status: "conflict", error: body.error, attempts: item.attempts + 1 });
        report.conflicts++;
      } else {
        // Error temporal: se reintenta en la siguiente corrida
        await updateItem({ ...item, attempts: item.attempts + 1, error: body.error });
        if (res.status >= 500 || res.status === 429) break; // 429: cuota (SEC-027), seguir en la próxima corrida
      }
    }
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

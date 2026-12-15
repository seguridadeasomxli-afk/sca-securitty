"use client";
import type { OfflineKind } from "./rules";

/**
 * Cola de registros de caseta capturados sin conexión (IndexedDB, D-048). Cada elemento
 * lleva el clientId del registro: reenviarlo no duplica (el servidor es idempotente).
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

export async function enqueue(item: Omit<QueueItem, "status" | "attempts">): Promise<void> {
  await tx("readwrite", (s) => s.put({ ...item, status: "pending", attempts: 0 }));
  changed();
}

export async function listQueue(): Promise<QueueItem[]> {
  const all = await tx<QueueItem[]>("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>);
  return all.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

export async function updateItem(item: QueueItem): Promise<void> {
  await tx("readwrite", (s) => s.put(item));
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
  stopped?: "offline" | "auth";
}

let running: Promise<SyncReport> | null = null;

/** Envía los pendientes del usuario actual, en orden de captura. Una corrida a la vez. */
export function syncQueue(userId: string): Promise<SyncReport> {
  if (running) return running;
  running = (async () => {
    const report: SyncReport = { synced: 0, conflicts: 0 };
    for (const item of await listQueue()) {
      if (item.status !== "pending" || item.userId !== userId) continue;
      let res: Response;
      try {
        res = await fetch("/api/caseta/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: item.kind, userId: item.userId, capturedAt: item.capturedAt, payload: item.payload }),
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
      if (body.status === "ok") {
        await removeItem(item.id);
        report.synced++;
      } else if (body.status === "conflict") {
        await updateItem({ ...item, status: "conflict", error: body.error, attempts: item.attempts + 1 });
        report.conflicts++;
      } else {
        // Error temporal: se reintenta en la siguiente corrida
        await updateItem({ ...item, attempts: item.attempts + 1, error: body.error });
        if (res.status >= 500) break;
      }
    }
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

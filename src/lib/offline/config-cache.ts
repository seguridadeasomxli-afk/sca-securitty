"use client";

/**
 * Copia local de la configuración de módulos de la caseta (IndexedDB), para que sin conexión la
 * tableta no capture acciones desactivadas. No contiene datos personales: solo claves de acciones.
 * El servidor vuelve a validar todo al sincronizar, contra la configuración de la hora de captura (D-062).
 */
export interface CachedConfig {
  checkpointId: string;
  keys: string[];
  savedAt: string;
}

const DB = "sca-config";
const STORE = "checkpoints";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "checkpointId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveConfig(checkpointId: string, keys: string[]): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).put({ checkpointId, keys, savedAt: new Date().toISOString() } satisfies CachedConfig);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  db.close();
}

export async function loadConfig(checkpointId: string): Promise<CachedConfig | null> {
  const db = await open();
  const row = await new Promise<CachedConfig | undefined>((resolve, reject) => {
    const r = db.transaction(STORE, "readonly").objectStore(STORE).get(checkpointId);
    r.onsuccess = () => resolve(r.result as CachedConfig | undefined);
    r.onerror = () => reject(r.error);
  });
  db.close();
  return row ?? null;
}

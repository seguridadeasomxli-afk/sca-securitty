"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { enqueue, isNetworkError, listQueue, QUEUE_EVENT, QueueUnavailableError, syncQueue, type QueueItem } from "@/lib/offline/queue";
import { fetchQueueKey, getStoredDevice, purgeQueueKeys } from "@/lib/offline/device";
import { offlineBlockReason, type OfflineKind } from "@/lib/offline/rules";
import { loadConfig } from "@/lib/offline/config-cache";
import { cn } from "@/lib/utils";

interface OfflineState {
  online: boolean;
  pending: number;
  conflicts: number;
  others: number;
  syncing: boolean;
  needsLogin: boolean;
  /** Mensaje si la tableta fue rechazada (revocada, firma inválida). */
  deviceProblem: string | null;
  userId: string;
  userName: string;
  syncNow: () => void;
}

const Ctx = createContext<OfflineState | null>(null);

export function useOffline(): OfflineState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useOffline fuera de OfflineProvider");
  return c;
}

/**
 * Estado de conexión, cola sin conexión y sincronización automática (D-048).
 * También registra el service worker que permite abrir la caseta sin red.
 */
export function OfflineProvider({ userId, userName, children }: { userId: string; userName: string; children: React.ReactNode }) {
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [deviceProblem, setDeviceProblem] = useState<string | null>(null);

  const refresh = useCallback(() => {
    listQueue()
      .then(setItems)
      .catch(() => undefined);
  }, []);

  const syncNow = useCallback(() => {
    if (!navigator.onLine) return;
    setSyncing(true);
    syncQueue(userId)
      .then((r) => {
        setNeedsLogin(r.stopped === "auth");
        setDeviceProblem(r.stopped === "device" ? "La tableta no fue aceptada para sincronizar (¿revocada?). Avisa a tu supervisor." : null);
        if (r.stopped === "offline") setOnline(false);
      })
      .catch(() => undefined)
      .finally(() => {
        setSyncing(false);
        refresh();
      });
  }, [userId, refresh]);

  // SEC-022: llave de la cola cifrada (solo tabletas registradas) y latido para detectar
  // cortes de conexión reales (D-S03). Si la sesión ya no es válida se borran las llaves.
  useEffect(() => {
    let stop = false;
    const beat = async () => {
      if (!navigator.onLine || !(await getStoredDevice())) return;
      try {
        const res = await fetch("/api/caseta/latido", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
        await res.text(); // consumir el cuerpo libera la conexión
        if (res.status === 401) await purgeQueueKeys();
      } catch {
        /* sin red: el corte se registra al reconectar */
      }
    };
    void (async () => {
      if (!(await getStoredDevice()) || !navigator.onLine) return;
      if (!stop && (await fetchQueueKey(userId))) refresh();
      void beat();
    })();
    const t = window.setInterval(beat, 60_000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [userId, refresh]);

  useEffect(() => {
    if (needsLogin) void purgeQueueKeys();
  }, [needsLogin]);

  useEffect(() => {
    setOnline(navigator.onLine);
    refresh();
    const up = () => {
      setOnline(true);
      syncNow();
    };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener(QUEUE_EVENT, refresh);
    syncNow();
    const t = window.setInterval(syncNow, 30_000);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener(QUEUE_EVENT, refresh);
      window.clearInterval(t);
    };
  }, [refresh, syncNow]);

  // Service worker: solo en producción (en desarrollo interfiere con la recarga en caliente)
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_SW_DEV !== "1") return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(async (reg) => {
        await navigator.serviceWorker.ready;
        (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ type: "warm" });
      })
      .catch((e) => console.warn("[sw]", e));
  }, []);

  const value = useMemo<OfflineState>(() => {
    const mine = items.filter((i) => i.userId === userId);
    return {
      online,
      pending: mine.filter((i) => i.status === "pending").length,
      conflicts: mine.filter((i) => i.status === "conflict").length,
      others: items.length - mine.length,
      syncing,
      needsLogin,
      deviceProblem,
      userId,
      userName,
      syncNow,
    };
  }, [items, online, syncing, needsLogin, deviceProblem, userId, userName, syncNow]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Indicador visible del estado de conexión y de la cola (barra superior). */
export function ConnectionIndicator() {
  const s = useOffline();
  const queued = s.pending + s.conflicts;
  if (s.online && queued === 0) {
    return (
      <span className="hidden items-center gap-1.5 text-xs text-muted-foreground md:flex" data-testid="connection" data-state="online">
        <Wifi className="size-4 text-success" /> En línea
      </span>
    );
  }
  return (
    <Link
      href="/caseta/pendientes"
      data-testid="connection"
      data-state={s.online ? "pending" : "offline"}
      className={cn(
        "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
        !s.online ? "bg-destructive text-destructive-foreground" : s.conflicts ? "bg-warning text-warning-foreground" : "bg-secondary",
      )}
    >
      {s.online ? <RefreshCw className={cn("size-4", s.syncing && "animate-spin")} /> : <CloudOff className="size-4" />}
      {s.online ? "Sincronizando" : "Sin conexión"}
      {queued > 0 && <span data-testid="queue-count">· {queued} pendiente{queued === 1 ? "" : "s"}</span>}
    </Link>
  );
}

export type QueuedOutcome<R> = { queued: true; message: string; failed?: false } | { queued: true; failed: true; message: string } | { queued: false; result: R };

/**
 * Ejecuta la Server Action; si no hay red (antes o durante el envío) guarda el registro en
 * la cola con su clientId y la hora de captura, para enviarlo al reconectar.
 */
export function useRunOrQueue() {
  const s = useOffline();
  return useCallback(
    async <R,>(job: { kind: OfflineKind; clientId: string; summary: string; payload: Record<string, unknown> }, call: () => Promise<R>): Promise<QueuedOutcome<R>> => {
      const queue = async (): Promise<QueuedOutcome<R>> => {
        // Configuración de módulos guardada en la tableta: no se captura lo desactivado
        const cpId = typeof job.payload.checkpointId === "string" ? job.payload.checkpointId : null;
        const cached = cpId ? await loadConfig(cpId).catch(() => null) : null;
        const blocked = offlineBlockReason(job.kind, job.payload, cached?.keys ?? null);
        if (blocked) return { queued: true, failed: true, message: blocked };
        try {
          await enqueueItem();
        } catch (e) {
          if (e instanceof QueueUnavailableError) return { queued: true, failed: true, message: e.message };
          throw e;
        }
        return { queued: true, message: `Sin conexión: «${job.summary}» se guardó cifrado en la tableta y se enviará al reconectar.` };
      };
      const enqueueItem = () =>
        enqueue({
          id: job.clientId,
          kind: job.kind,
          userId: s.userId,
          userName: s.userName,
          capturedAt: new Date().toISOString(),
          summary: job.summary,
          payload: job.payload,
        });
      if (!navigator.onLine) return queue();
      try {
        return { queued: false, result: await call() };
      } catch (e) {
        if (isNetworkError(e)) return queue();
        throw e;
      }
    },
    [s.userId, s.userName],
  );
}

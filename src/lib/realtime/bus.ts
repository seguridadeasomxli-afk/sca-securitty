import "server-only";
import { EventEmitter } from "node:events";
import { Client } from "pg";
import { prisma } from "@/lib/db";
import { LIVE_CHANNEL } from "./notify";
import { log } from "@/lib/log";
import { invalidateConfigVersion } from "@/lib/modules/service";

/** Evento en vivo: qué cambió y en qué sitio (null si no aplica a un sitio). */
export interface LiveEvent {
  action: string;
  entityType: string | null;
  entityId: string | null;
  siteId: string | null;
  at: number;
}

interface BusState {
  emitter: EventEmitter;
  client: Client | null;
  connecting: Promise<void> | null;
  siteCache: Map<string, string | null>;
  retryTimer: NodeJS.Timeout | null;
}

// Una sola conexión LISTEN por proceso (sobrevive a la recarga en caliente de desarrollo).
const g = globalThis as unknown as { __scaBus?: BusState };
const state: BusState = (g.__scaBus ??= {
  emitter: new EventEmitter().setMaxListeners(0),
  client: null,
  connecting: null,
  siteCache: new Map(),
  retryTimer: null,
});

function connectionString(): string {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.searchParams.delete("schema");
  return url.toString();
}

/** Sitio de la entidad afectada, para filtrar el flujo por sitio. */
async function resolveSite(entityType: string | null, id: string | null): Promise<string | null> {
  if (!entityType || !id) return null;
  const key = `${entityType}:${id}`;
  if (state.siteCache.has(key)) return state.siteCache.get(key)!;
  const sel = { select: { siteId: true } } as const;
  let siteId: string | null = null;
  switch (entityType) {
    case "AccessRecord":
      siteId = (await prisma.accessRecord.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "VehicleAccess":
      siteId = (await prisma.vehicleAccess.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "CargoAccess":
      siteId = (await prisma.cargoAccess.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "UtilityTrip":
      siteId = (await prisma.utilityTrip.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "YardStay":
      siteId = (await prisma.yardStay.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "PensionStay":
      siteId = (await prisma.pensionStay.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "DockCall":
      siteId = (await prisma.dockCall.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "Alert":
      siteId = (await prisma.alert.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "ExceptionAuthorization":
      siteId = (await prisma.exceptionAuthorization.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "Visit":
      siteId = (await prisma.visit.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "MusterEvent":
      siteId = (await prisma.musterEvent.findUnique({ where: { id }, ...sel }))?.siteId ?? null;
      break;
    case "ShiftHandover":
      siteId = (await prisma.shiftHandover.findUnique({ where: { id }, select: { checkpoint: { select: { siteId: true } } } }))?.checkpoint.siteId ?? null;
      break;
    case "ShiftLogEntry":
      siteId = (await prisma.shiftLogEntry.findUnique({ where: { id }, select: { checkpoint: { select: { siteId: true } } } }))?.checkpoint.siteId ?? null;
      break;
    default:
      return null;
  }
  if (state.siteCache.size > 5000) state.siteCache.clear();
  if (siteId) state.siteCache.set(key, siteId);
  return siteId;
}

function scheduleReconnect() {
  if (state.retryTimer) return;
  state.retryTimer = setTimeout(() => {
    state.retryTimer = null;
    void ensureListener();
  }, 2000);
}

async function ensureListener(): Promise<void> {
  if (state.client) return;
  if (state.connecting) return state.connecting;
  state.connecting = (async () => {
    const client = new Client({ connectionString: connectionString() });
    client.on("notification", (msg) => {
      if (msg.channel !== LIVE_CHANNEL || !msg.payload) return;
      let p: { a?: string; t?: string | null; i?: string | null; s?: string };
      try {
        p = JSON.parse(msg.payload);
      } catch {
        return;
      }
      // Configuración de módulos cambiada (aquí u otra instancia): no esperar la caché de 1 s
      if (p.a === "CONFIG") invalidateConfigVersion();
      void (p.s ? Promise.resolve(p.s) : resolveSite(p.t ?? null, p.i ?? null))
        .catch(() => null)
        .then((siteId) => {
          state.emitter.emit("event", { action: p.a ?? "", entityType: p.t ?? null, entityId: p.i ?? null, siteId: siteId ?? null, at: Date.now() } satisfies LiveEvent);
        });
    });
    const drop = (err?: unknown) => {
      if (err) log.error("realtime.connection_lost", { err });
      if (state.client === client) state.client = null;
      client.removeAllListeners();
      client.end().catch(() => undefined);
      // Los clientes recargan su vista completa al reconectar
      state.emitter.emit("event", { action: "RESYNC", entityType: null, entityId: null, siteId: null, at: Date.now() } satisfies LiveEvent);
      scheduleReconnect();
    };
    client.on("error", drop);
    client.on("end", () => drop());
    try {
      await client.connect();
      await client.query(`LISTEN ${LIVE_CHANNEL}`);
      state.client = client;
    } catch (err) {
      drop(err);
    }
  })().finally(() => {
    state.connecting = null;
  });
  return state.connecting;
}

/** Suscribe a los eventos en vivo. Devuelve la función para cancelar. */
export function subscribeLive(fn: (e: LiveEvent) => void): () => void {
  void ensureListener();
  state.emitter.on("event", fn);
  return () => {
    state.emitter.off("event", fn);
  };
}

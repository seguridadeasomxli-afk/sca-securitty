import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";
import { appConnectionLimits, pgAdapter } from "./prisma-adapter";
import { fieldEncryptionExtension } from "./security/field-encryption";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Cifrado de campos sensibles en todas las consultas de la aplicación (SEC-013). El tipo se
// conserva: la extensión no cambia la forma de los modelos.
const base: PrismaClient =
  globalForPrisma.prisma ??
  (new PrismaClient({ adapter: pgAdapter(process.env.DATABASE_URL, appConnectionLimits()), log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] }).$extends(
    fieldEncryptionExtension,
  ) as unknown as PrismaClient);

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = base;

export type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

/**
 * Alcance de sitio a nivel base de datos (RLS, SEC-020 / D-S10). Dentro de `withSiteScope`
 * todas las consultas que usan `prisma` —también las de módulos que no saben nada del
 * alcance— corren en una transacción con `sca.site_ids` fijado, y PostgreSQL filtra las tablas
 * con política `site_scope` aunque la consulta olvide el filtro.
 */
const scopeStore = new AsyncLocalStorage<Tx>();

function inScopeTransaction(tx: Tx) {
  // Dentro del alcance ya hay una transacción: las anidadas reutilizan la misma.
  return async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (t: Tx) => unknown)(tx);
    if (Array.isArray(arg)) {
      const out: unknown[] = [];
      for (const p of arg) out.push(await p);
      return out;
    }
    throw new Error("$transaction no soportado dentro de withSiteScope");
  };
}

export const prisma: PrismaClient = new Proxy(base, {
  get(target, prop, receiver) {
    const tx = scopeStore.getStore();
    if (!tx) return Reflect.get(target, prop, receiver);
    if (prop === "$transaction") return inScopeTransaction(tx);
    const value = Reflect.get(tx as object, prop);
    return typeof value === "function" ? value.bind(tx) : value;
  },
});

/** Ejecuta `fn` con RLS por sitio. `siteIds === null` = alcance organizacional (sin restricción). */
export async function withSiteScope<T>(siteIds: string[] | null, fn: () => Promise<T>): Promise<T> {
  if (siteIds === null || scopeStore.getStore()) return fn();
  const value = siteIds.length ? siteIds.join(",") : "-"; // "-" no coincide con ningún sitio
  return base.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('sca.site_ids', ${value}, true)`;
      return scopeStore.run(tx, fn);
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Prisma 7 se conecta a PostgreSQL mediante el adaptador `pg` (sin motor binario). Se usa en la
 * app, el seed, el bootstrap y las pruebas. El parámetro `?schema=` de las URL heredadas no es
 * un parámetro de libpq: se quita de la URL y se pasa al adaptador.
 */
/** Límites de la conexión de la app (SEC-027): ninguna consulta ni transacción ociosa se eterniza. */
export function appConnectionLimits(): { statement_timeout: number; idle_in_transaction_session_timeout: number } {
  const ms = Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 30_000);
  return { statement_timeout: Number.isFinite(ms) && ms > 0 ? ms : 30_000, idle_in_transaction_session_timeout: 60_000 };
}

export function pgAdapter(url: string | undefined = process.env.DATABASE_URL, limits: Partial<ReturnType<typeof appConnectionLimits>> = {}): PrismaPg {
  // Sin URL no se lanza al importar (pruebas unitarias que no tocan la BD): la primera consulta
  // falla contra un host que nombra la variable faltante. En producción config-check la exige.
  if (!url) return new PrismaPg({ connectionString: "postgresql://falta-DATABASE_URL.invalid/sca" });
  const u = new URL(url);
  const schema = u.searchParams.get("schema") ?? undefined;
  u.searchParams.delete("schema");
  return new PrismaPg({ connectionString: u.toString(), ...limits }, schema ? { schema } : undefined);
}

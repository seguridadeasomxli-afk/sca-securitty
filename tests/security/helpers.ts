import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
import pg from "pg";
export { PNG, loadUser } from "../integration/helpers";

/** Conexión con el rol DUEÑO (solo para preparar/restaurar escenarios de ataque en pruebas). */
export async function ownerClient(): Promise<pg.Client> {
  const url = (process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL ?? "").replace(/\?schema=public$/, "");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Usuario de BD con el que corre la aplicación en esta prueba. */
export async function appDbRole(prisma: { $queryRaw: (q: TemplateStringsArray) => Promise<unknown> }): Promise<string> {
  const rows = (await prisma.$queryRaw`SELECT current_user AS u`) as { u: string }[];
  return rows[0]!.u;
}

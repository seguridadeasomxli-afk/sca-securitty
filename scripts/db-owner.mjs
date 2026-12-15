#!/usr/bin/env node
// Ejecuta un comando con la conexión del DUEÑO del esquema (MIGRATE_DATABASE_URL), no con la
// de la aplicación (DATABASE_URL, rol sca_app de mínimo privilegio). Lo usan migraciones,
// seed y db:bootstrap (SEC-020, D-S09). Sin MIGRATE_DATABASE_URL usa DATABASE_URL.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
if (process.env.MIGRATE_DATABASE_URL) process.env.DATABASE_URL = process.env.MIGRATE_DATABASE_URL;
const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error("Uso: node scripts/db-owner.mjs <comando> [args…]");
  process.exit(2);
}
const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);

import { existsSync } from "node:fs";
import type { PrismaConfig } from "prisma/config";

// Prisma 7 ya no lee .env por su cuenta. `scripts/db-owner.mjs` fija DATABASE_URL al rol dueño
// (MIGRATE_DATABASE_URL) para migraciones y seed (SEC-020).
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");

// Solo tipos de "prisma/config": el contenedor de producción ejecuta la CLI desde /opt/prisma-cli
// y este archivo no debe requerir paquetes en tiempo de ejecución.
export default {
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed/index.ts",
  },
  datasource: {
    // `generate` no necesita conexión; migrate/seed sí (falla con mensaje claro si falta)
    url: process.env.DATABASE_URL ?? "",
  },
} satisfies PrismaConfig;

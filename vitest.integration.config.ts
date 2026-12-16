import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Prisma 7 (adaptador pg) ya no lee .env por su cuenta
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");

// Requiere PostgreSQL migrado y con seed (npm run db:seed)
export default defineConfig({
  plugins: [tsconfigPaths()],
  // "server-only" lanza error fuera de React Server Components; en pruebas se sustituye por un módulo vacío.
  resolve: { alias: { "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)) } },
  test: { environment: "node", include: ["tests/integration/**/*.test.ts"], testTimeout: 30_000, fileParallelism: false },
});

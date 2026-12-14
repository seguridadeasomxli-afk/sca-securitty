import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Requiere PostgreSQL migrado y con seed (npm run db:seed)
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: { environment: "node", include: ["tests/integration/**/*.test.ts"], testTimeout: 30_000, fileParallelism: false },
});

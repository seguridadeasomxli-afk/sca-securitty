// Arranque del contenedor de producción (imagen distroless, sin shell; SEC-017, SEC-020).
// 1) `prisma migrate deploy` con el rol dueño (MIGRATE_DATABASE_URL) en un proceso hijo.
// 2) Quita la credencial del dueño del entorno y arranca el servidor de Next con sca_app.
import { spawnSync } from "node:child_process";

const owner = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL;
if (process.env.SCA_SKIP_MIGRATIONS !== "true") {
  const r = spawnSync(process.execPath, ["/opt/prisma-cli/node_modules/prisma/build/index.js", "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: owner },
  });
  if (r.status !== 0) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", event: "startup.migrate_failed", status: r.status }));
    process.exit(r.status ?? 1);
  }
}
// Tarea de migración de un solo uso (ECS, docs/despliegue/runbooks/01): migra y termina.
if (process.env.SCA_MIGRATE_ONLY === "true") process.exit(0);
delete process.env.MIGRATE_DATABASE_URL;
await import("./server.js");

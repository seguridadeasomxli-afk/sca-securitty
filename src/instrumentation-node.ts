/**
 * Arranque del servidor en el runtime de Node (lo carga `instrumentation.ts`): valida la
 * configuración (SEC-002) y programa las tareas periódicas (D-035). Solo dispara peticiones
 * internas a /api/tareas/* para no cargar aquí el código de la aplicación.
 * Se desactiva con SCA_SCHEDULER=off (p. ej. en réplicas que no deben ejecutarlas).
 */
import { checkConfig } from "./lib/config-check";
import { taskToken } from "./lib/tasks";

export async function registerNode() {
  // SEC-002: en producción no se arranca con secretos de ejemplo o débiles
  const issues = checkConfig(process.env);
  for (const i of issues) console[i.level === "error" ? "error" : "warn"](`[config] ${i.level === "error" ? "ERROR" : "aviso"} ${i.key}: ${i.message}`);
  if (issues.some((i) => i.level === "error") && process.env.NODE_ENV === "production") {
    console.error("[config] Configuración insegura: el servidor no arranca. Corrige .env (ver README › Despliegue).");
    process.exit(1);
  }
  if (process.env.SCA_SCHEDULER === "off") return;
  const g = globalThis as unknown as { __scaTasks?: boolean };
  if (g.__scaTasks) return;
  g.__scaTasks = true;
  const base = process.env.SCA_INTERNAL_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`;
  const token = await taskToken();
  const run = (job: string) => {
    fetch(`${base}/api/tareas/${job}`, { method: "POST", headers: { "x-sca-task": token }, signal: AbortSignal.timeout(50_000) }).catch(() => undefined);
  };
  // Se espera a que el servidor acepte peticiones
  setTimeout(() => {
    setInterval(() => run("avisos"), 10_000).unref();
    setInterval(() => run("alertas"), 60_000).unref();
    setInterval(() => run("reportes"), 60_000).unref();
    setInterval(() => run("retencion"), 60 * 60_000).unref();
    setInterval(() => run("cadena"), 60 * 60_000).unref(); // SEC-003: verificación de la bitácora
    run("cadena");
    run("alertas");
    run("reportes");
    run("retencion");
  }, 15_000).unref();
  console.info("[tareas] programador iniciado");
}

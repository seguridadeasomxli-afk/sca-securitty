/**
 * Arranque del servidor: programa las tareas periódicas (D-035). Solo dispara peticiones
 * internas a /api/tareas/* para no cargar aquí el código de la aplicación.
 * Se desactiva con SCA_SCHEDULER=off (p. ej. en réplicas que no deben ejecutarlas).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SCA_SCHEDULER === "off") return;
  const g = globalThis as unknown as { __scaTasks?: boolean };
  if (g.__scaTasks) return;
  g.__scaTasks = true;
  const { taskToken } = await import("./lib/tasks");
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
    run("alertas");
    run("reportes");
    run("retencion");
  }, 15_000).unref();
  console.info("[tareas] programador iniciado");
}

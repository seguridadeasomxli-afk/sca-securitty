/** Arranque del servidor: tareas periódicas de alertas (desactivables con SCA_SCHEDULER=off). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SCA_SCHEDULER === "off") return;
  const { startScheduler } = await import("./lib/alerts/scheduler");
  startScheduler();
}

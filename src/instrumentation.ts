/**
 * Gancho de arranque de Next. El código de Node vive en `instrumentation-node.ts`; la
 * condición sobre NEXT_RUNTIME permite que el compilador lo excluya del runtime edge.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNode } = await import("./instrumentation-node");
    await registerNode();
  }
}

/**
 * Errores no atrapados de páginas, Server Actions y route handlers (SEC-016): una línea JSON
 * enmascarada con el ID de correlación, y cuenta para la alerta de picos de errores 500.
 */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("./lib/log");
  const rid = request.headers["x-request-id"];
  log.error("request.unhandled", {
    requestId: Array.isArray(rid) ? rid[0] : rid,
    method: request.method,
    route: context.routePath,
    routeType: context.routeType,
    err,
  });
  try {
    const { recordStatus } = await import("./lib/security/anomalies");
    await recordStatus("error");
  } catch (e) {
    log.warn("request.unhandled_count_failed", { err: e });
  }
}

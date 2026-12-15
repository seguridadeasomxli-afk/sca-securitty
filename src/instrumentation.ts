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

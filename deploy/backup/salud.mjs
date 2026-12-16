// Healthcheck del contenedor: sano si el último respaldo de BD exitoso es reciente
// (≤ 2.5 intervalos) o si el servicio acaba de arrancar.
import { readState, CONFIG } from "./lib.mjs";

const s = await readState();
const limit = CONFIG.intervalMinutes * 2.5 * 60_000;
const now = Date.now();
const last = s.lastDatabaseOk ? now - new Date(s.lastDatabaseOk).getTime() : Infinity;
const started = s.serviceStartedAt ? now - new Date(s.serviceStartedAt).getTime() : Infinity;
process.exit(last <= limit || started <= limit ? 0 : 1);

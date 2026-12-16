import Redis from "ioredis";
import { NextResponse, type NextRequest } from "next/server";
import { dispatchAlerts, runAlertSweeps } from "@/lib/alerts/sweeps";
import { ensureReportWorker, enqueueReport } from "@/lib/analytics/report-queue";
import { claimDueReports } from "@/lib/analytics/reports";
import { runRetention } from "@/lib/privacy/retention";
import { verifyAuditChainJob } from "@/lib/security/audit-chain";
import { checkBackupsJob } from "@/lib/security/backup-monitor";
import { isValidTaskToken } from "@/lib/tasks";
import { denied } from "@/lib/security/anomalies";
import { log } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JOBS: Record<string, { ttlMs: number; run: () => Promise<unknown> }> = {
  avisos: { ttlMs: 9_000, run: () => dispatchAlerts() },
  alertas: { ttlMs: 55_000, run: () => runAlertSweeps() },
  reportes: { ttlMs: 55_000, run: () => runDueReports() },
  retencion: { ttlMs: 50 * 60_000, run: () => runRetention() },
  cadena: { ttlMs: 30 * 60_000, run: () => verifyAuditChainJob() },
  respaldos: { ttlMs: 10 * 60_000, run: () => checkBackupsJob() }, // SEC-018
};

/** Reportes programados vencidos → cola de BullMQ (o en línea sin Redis). */
async function runDueReports() {
  ensureReportWorker();
  const claimed = await claimDueReports();
  for (const c of claimed) await enqueueReport(c.id, c.runAt);
  if (claimed.length) log.info("tasks.reports_enqueued", { count: claimed.length });
  return { reports: claimed.length };
}

let redis: Redis | null | undefined;
function lockClient(): Redis | null {
  if (redis !== undefined) return redis;
  if (!process.env.REDIS_URL) return (redis = null);
  redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  redis.on("error", () => undefined);
  return redis;
}

/** Tareas internas: solo con el token del servidor. Con varias instancias corre una a la vez. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  if (!(await isValidTaskToken(req.headers.get("x-sca-task")))) return denied(401, { error: "No autorizado" });
  const { job } = await params;
  const task = JOBS[job];
  if (!task) return NextResponse.json({ error: "Tarea desconocida" }, { status: 404 });
  const r = lockClient();
  if (r && r.status === "ready") {
    const ok = await r.set(`sca:lock:${job}`, String(process.pid), "PX", task.ttlMs, "NX").catch(() => "OK");
    if (ok !== "OK") return NextResponse.json({ skipped: true });
  }
  try {
    const result = await task.run();
    if (job === "alertas" && result && Object.values(result as Record<string, number>).some((n) => n > 0)) {
      log.info("tasks.alert_sweep", { result });
    }
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    log.error("tasks.failed", { job, err });
    return NextResponse.json({ error: "Falló la tarea" }, { status: 500 });
  }
}

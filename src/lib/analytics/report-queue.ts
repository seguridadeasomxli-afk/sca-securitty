import "server-only";
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { runScheduledReport } from "./reports";

/**
 * Cola de reportes programados (BullMQ + Redis, D-047). El trabajador vive en el mismo
 * proceso del servidor; sin Redis el reporte se genera en línea.
 */
const QUEUE = "sca-reports";

interface ReportJob {
  reportId: string;
  runAt: string;
  manualBy?: string;
}

type G = { __scaReportQueue?: Queue<ReportJob> | null; __scaReportWorker?: Worker<ReportJob> | null };
const g = globalThis as unknown as G;

function connection(): ConnectionOptions | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  // BullMQ exige maxRetriesPerRequest: null en las conexiones bloqueantes del trabajador
  return { url, maxRetriesPerRequest: null, enableOfflineQueue: true } as ConnectionOptions;
}

function queue(): Queue<ReportJob> | null {
  if (g.__scaReportQueue !== undefined) return g.__scaReportQueue;
  const conn = connection();
  if (!conn) return (g.__scaReportQueue = null);
  const q = new Queue<ReportJob>(QUEUE, {
    connection: conn,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  });
  q.on("error", (err) => console.error("[reportes] cola:", err.message));
  return (g.__scaReportQueue = q);
}

/** Arranca (una vez por proceso) el trabajador que genera y envía los reportes. */
export function ensureReportWorker(): void {
  if (g.__scaReportWorker !== undefined) return;
  const conn = connection();
  if (!conn) {
    g.__scaReportWorker = null;
    return;
  }
  const w = new Worker<ReportJob>(
    QUEUE,
    async (job) => runScheduledReport(job.data.reportId, { now: job.data.manualBy ? new Date() : new Date(job.data.runAt), manualBy: job.data.manualBy }),
    { connection: conn, concurrency: 1 },
  );
  w.on("failed", (job, err) => console.error(`[reportes] ${job?.data.reportId} falló (intento ${job?.attemptsMade}):`, err.message));
  w.on("completed", (job, res) => console.info(`[reportes] ${job.data.reportId}: ${JSON.stringify(res)}`));
  w.on("error", (err) => console.error("[reportes] trabajador:", err.message));
  g.__scaReportWorker = w;
}

/**
 * Encola una ejecución. El jobId (reporte + hora programada) evita duplicados.
 * Si Redis no está disponible, se ejecuta en línea (sin reintentos).
 */
export async function enqueueReport(reportId: string, runAt: Date, manualBy?: string): Promise<"queued" | "inline"> {
  const q = queue();
  if (q) {
    try {
      ensureReportWorker();
      const jobId = manualBy ? `${reportId}-manual-${Date.now()}` : `${reportId}-${runAt.getTime()}`;
      await Promise.race([
        q.add("run", { reportId, runAt: runAt.toISOString(), manualBy }, { jobId }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("Redis no responde")), 3_000)),
      ]);
      return "queued";
    } catch (err) {
      console.warn("[reportes] sin cola, ejecución en línea:", err instanceof Error ? err.message : err);
    }
  }
  await runScheduledReport(reportId, { now: manualBy ? new Date() : runAt, manualBy }).catch((err) => {
    console.error(`[reportes] ${reportId} falló:`, err instanceof Error ? err.message : err);
  });
  return "inline";
}

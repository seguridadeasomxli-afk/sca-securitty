import "server-only";
import { loadUser, type CurrentUser } from "@/lib/auth/load-user";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/mail";
import { siteYmd } from "@/lib/time";
import { describeFilter } from "./describe";
import { dashboardPdf, dashboardXlsx } from "./export";
import { BASE_KEYS, reportPeriod } from "./filters";
import { dashboard } from "./queries";
import { analyticsScope } from "./scope";

import { computeNextRun, type Frequency } from "./schedule";

export { computeNextRun, type Frequency };

export const FREQUENCY_LABEL: Record<Frequency, string> = { DAILY: "Diario", WEEKLY: "Semanal", MONTHLY: "Mensual" };

/** Reportes que el usuario administra: los suyos, o todos si su alcance es organizacional. */
export function manageableWhere(user: CurrentUser) {
  return { deletedAt: null, ...(user.siteIds === null ? {} : { createdById: user.id }) };
}

/** Solo las llaves de filtro base (sin fechas ni drill-down) se guardan en el reporte. */
export function pickBaseFilters(input: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of BASE_KEYS) {
    const v = input[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

/**
 * Reclama los reportes vencidos: avanza `nextRunAt` de forma condicional para que una
 * sola instancia los tome aunque haya varias (D-047). Devuelve los reclamados con su hora.
 */
export async function claimDueReports(now = new Date()): Promise<{ id: string; runAt: Date }[]> {
  const due = await prisma.scheduledReport.findMany({
    where: { active: true, deletedAt: null, nextRunAt: { lte: now } },
    select: { id: true, frequency: true, hour: true, timezone: true, nextRunAt: true },
    take: 50,
  });
  const claimed: { id: string; runAt: Date }[] = [];
  for (const r of due) {
    const next = computeNextRun(r.frequency, r.hour, r.timezone, now);
    const res = await prisma.scheduledReport.updateMany({ where: { id: r.id, nextRunAt: r.nextRunAt }, data: { nextRunAt: next } });
    if (res.count === 1) claimed.push({ id: r.id, runAt: r.nextRunAt! });
  }
  return claimed;
}

export interface RunResult {
  status: "OK" | "ERROR" | "SKIPPED";
  file?: string;
  bytes?: number;
  sent?: boolean;
  error?: string;
}

/**
 * Genera y envía un reporte con el alcance y permisos VIGENTES de quien lo creó (D-047).
 * Lanza en errores transitorios (BD, SMTP) para que la cola reintente; los errores
 * permanentes (sin permiso, usuario inactivo) se guardan y no se reintentan.
 */
export async function runScheduledReport(id: string, opts: { now?: Date; manualBy?: string } = {}): Promise<RunResult> {
  const now = opts.now ?? new Date();
  const report = await prisma.scheduledReport.findFirst({ where: { id, deletedAt: null } });
  if (!report) return { status: "SKIPPED", error: "El reporte no existe" };
  const fail = async (error: string): Promise<RunResult> => {
    await prisma.scheduledReport.update({ where: { id }, data: { lastStatus: "ERROR", lastError: error, lastRunAt: now } });
    return { status: "ERROR", error };
  };
  const owner = await loadUser(report.createdById);
  if (!owner) return fail("El usuario que creó el reporte está inactivo.");
  if (!owner.permissions.has("analytics.view") || !owner.permissions.has("reports.export")) {
    return fail("El usuario que creó el reporte ya no tiene permiso de analítica y exportación.");
  }
  try {
    const period = reportPeriod(report.frequency, siteYmd(now, report.timezone));
    const base = pickBaseFilters((report.filters ?? {}) as Record<string, unknown>);
    const { filter, siteIds } = await analyticsScope(owner, { ...base, ...period });
    const data = await dashboard(siteIds, filter);
    const label = FREQUENCY_LABEL[report.frequency];
    const meta = {
      title: `${report.name} (${label.toLowerCase()})`,
      filters: await describeFilter(filter, siteIds),
      generatedAt: new Intl.DateTimeFormat("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: report.timezone }).format(now),
      generatedBy: `Reporte programado de ${owner.name}`,
    };
    const format = report.format === "pdf" ? "pdf" : "xlsx";
    const buf = format === "pdf" ? await dashboardPdf(data, meta) : await dashboardXlsx(data, meta);
    const file = `reporte-${filter.desde}-a-${filter.hasta}.${format}`;
    const k = data.kpis;
    const text = [
      `${report.name} — ${label}`,
      `Periodo: ${filter.desde} a ${filter.hasta}`,
      "",
      `Accesos de personas: ${k.accesses}`,
      `Personas únicas: ${k.uniquePersons}`,
      `Unidades de carga: ${k.cargoUnits}`,
      `Alertas: ${k.alerts} (atendidas: ${k.alertsAttended})`,
      `Rechazos de acceso: ${k.rejections}`,
      "",
      `Se adjunta el reporte completo (${format.toUpperCase()}).`,
      "Mensaje automático del Sistema de Control de Accesos (SCA).",
    ].join("\n");
    const { sent } = await sendMail({
      to: report.recipients.join(", "),
      subject: `SCA · ${report.name} · ${filter.desde} a ${filter.hasta}`,
      text,
      attachments: [{ filename: file, content: buf }],
    });
    await prisma.scheduledReport.update({ where: { id }, data: { lastStatus: "OK", lastError: null, lastRunAt: now } });
    await writeAudit({
      userId: opts.manualBy ?? null,
      action: "EXPORT",
      entityType: "ScheduledReport",
      entityId: id,
      after: { kind: "scheduled", manual: !!opts.manualBy, format, period, recipients: report.recipients.length, sent },
    });
    return { status: "OK", file, bytes: buf.length, sent };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.scheduledReport.update({ where: { id }, data: { lastStatus: "ERROR", lastError: msg.slice(0, 500), lastRunAt: now } }).catch(() => undefined);
    throw err;
  }
}

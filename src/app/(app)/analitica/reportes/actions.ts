"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { enqueueReport } from "@/lib/analytics/report-queue";
import { computeNextRun, manageableWhere, pickBaseFilters } from "@/lib/analytics/reports";
import { resolveSiteFilter } from "@/lib/rbac/scope";
import { DEFAULT_TIMEZONE } from "@/lib/time";
import { scheduledReportSchema } from "@/lib/validation/reports";

const BASE = "/analitica/reportes";

function back(params: Record<string, string>): never {
  redirect(`${BASE}?${new URLSearchParams(params).toString()}`);
}

async function findManageable(user: CurrentUser, id: string) {
  const r = await prisma.scheduledReport.findFirst({ where: { id, ...manageableWhere(user) } });
  if (!r) back({ error: "Reporte no encontrado." });
  return r;
}

/** Filtros base validados contra el alcance del usuario; la zona horaria sale del sitio. */
async function scopedFilters(user: CurrentUser, formData: FormData) {
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const filters = pickBaseFilters(raw);
  if (filters.sitio && !resolveSiteFilter(user, filters.sitio)?.includes(filters.sitio)) back({ error: "Sitio fuera de tu alcance." });
  const siteIds = filters.sitio ? [filters.sitio] : user.siteIds;
  if (filters.caseta) {
    const cp = await prisma.checkpoint.findFirst({ where: { id: filters.caseta, deletedAt: null, ...(siteIds ? { siteId: { in: siteIds } } : {}) } });
    if (!cp) delete filters.caseta;
  }
  const site = await prisma.site.findFirst({
    where: { deletedAt: null, ...(siteIds ? { id: { in: siteIds } } : {}) },
    orderBy: { name: "asc" },
    select: { timezone: true },
  });
  return { filters, timezone: site?.timezone ?? DEFAULT_TIMEZONE };
}

export async function saveReportAction(formData: FormData) {
  const user = await requirePermission("reports.schedule");
  const id = String(formData.get("id") ?? "") || null;
  const parsed = scheduledReportSchema.safeParse({
    name: formData.get("name"),
    frequency: formData.get("frequency"),
    format: formData.get("format"),
    hour: formData.get("hour"),
    recipients: String(formData.get("recipients") ?? ""),
  });
  if (!parsed.success) {
    back({ error: parsed.error.issues.map((i) => i.message).join(" · "), ...(id ? { editar: id } : { nuevo: "1" }) });
  }
  const data = parsed.data;
  const { filters, timezone } = await scopedFilters(user, formData);
  const nextRunAt = computeNextRun(data.frequency, data.hour, timezone);
  const values = { name: data.name, frequency: data.frequency, format: data.format, hour: data.hour, recipients: data.recipients, filters, timezone, nextRunAt };
  if (id) {
    const before = await findManageable(user, id);
    await prisma.$transaction(async (tx) => {
      await tx.scheduledReport.update({ where: { id }, data: values });
      await writeAudit({ userId: user.id, action: "UPDATE", entityType: "ScheduledReport", entityId: id, before, after: values }, tx);
    });
  } else {
    await prisma.$transaction(async (tx) => {
      const r = await tx.scheduledReport.create({ data: { ...values, createdById: user.id } });
      await writeAudit({ userId: user.id, action: "CREATE", entityType: "ScheduledReport", entityId: r.id, after: values }, tx);
    });
  }
  revalidatePath(BASE);
  back({ ok: id ? "Reporte actualizado." : "Reporte programado." });
}

export async function toggleReportAction(formData: FormData) {
  const user = await requirePermission("reports.schedule");
  const r = await findManageable(user, String(formData.get("id")));
  const active = !r.active;
  const nextRunAt = active ? computeNextRun(r.frequency, r.hour, r.timezone) : r.nextRunAt;
  await prisma.$transaction(async (tx) => {
    await tx.scheduledReport.update({ where: { id: r.id }, data: { active, nextRunAt } });
    await writeAudit({ userId: user.id, action: "UPDATE", entityType: "ScheduledReport", entityId: r.id, before: { active: r.active }, after: { active } }, tx);
  });
  revalidatePath(BASE);
  back({ ok: active ? "Reporte reactivado." : "Reporte pausado." });
}

export async function deleteReportAction(formData: FormData) {
  const user = await requirePermission("reports.schedule");
  const r = await findManageable(user, String(formData.get("id")));
  await prisma.$transaction(async (tx) => {
    await tx.scheduledReport.update({ where: { id: r.id }, data: { deletedAt: new Date(), active: false } });
    await writeAudit({ userId: user.id, action: "DELETE", entityType: "ScheduledReport", entityId: r.id, before: r }, tx);
  });
  revalidatePath(BASE);
  back({ ok: "Reporte eliminado." });
}

export async function sendNowAction(formData: FormData) {
  const user = await requirePermission("reports.schedule");
  const r = await findManageable(user, String(formData.get("id")));
  const mode = await enqueueReport(r.id, new Date(), user.id);
  revalidatePath(BASE);
  back({ ok: mode === "queued" ? "Envío en cola; en unos segundos verás el resultado." : "Reporte generado y enviado." });
}

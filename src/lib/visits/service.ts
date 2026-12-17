import "server-only";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { formatSiteDateTime, formatSiteTime, localToUtc } from "@/lib/time";
import { sendMailInBackground } from "@/lib/mail";
import { siteAllowed } from "@/lib/security/anomalies";
import { assertSiteActions } from "@/lib/modules/guards";
import { signedVisitQr, type VisitSigFields } from "@/lib/security/signed-codes";

export class VisitError extends Error {}

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida.");

export const visitSchema = z
  .object({
    siteId: z.string().min(1, "Selecciona el sitio."),
    hostEmployeeId: z.string().optional().nullable(),
    visitorName: z.string().trim().min(5, "Nombre completo del visitante.").max(150),
    visitorEmail: z.string().trim().email("Correo inválido.").max(150).optional().or(z.literal("")),
    companyId: z.string().optional().nullable(),
    visitorCompanyName: z.string().trim().max(200).optional().nullable(),
    reasonId: z.string().optional().nullable(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida."),
    start: hm,
    end: hm,
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((v) => v.end > v.start, { path: ["end"], message: "La hora de fin debe ser posterior al inicio." });
export type VisitInput = z.infer<typeof visitSchema>;

type QrVisit = VisitSigFields & { qrSigned: boolean };

/** Contenido del QR que el visitante presenta en caseta: firmado (SEC-023) salvo citas anteriores. */
export const visitQrPayload = (v: QrVisit) => (v.qrSigned ? signedVisitQr(v) : `SCA-VISITA:${v.qrToken}`);

export async function visitQrDataUrl(v: QrVisit): Promise<string> {
  return QRCode.toDataURL(visitQrPayload(v), { margin: 1, width: 320, errorCorrectionLevel: "M" });
}

async function myEmployeeId(userId: string): Promise<string | null> {
  return (await prisma.user.findUnique({ where: { id: userId }, select: { employeeId: true } }))?.employeeId ?? null;
}

/** Filtro de visitas visibles: las propias (anfitrión) o las de sus sitios (pre-registro a nombre de cualquiera). */
export async function visitScope(user: CurrentUser): Promise<Prisma.VisitWhereInput> {
  if (user.permissions.has("visit.preregister.any")) return user.siteIds === null ? {} : { siteId: { in: user.siteIds } };
  const emp = await myEmployeeId(user.id);
  return emp ? { hostEmployeeId: emp } : { id: "__none__" };
}

export async function createVisit(user: CurrentUser, input: VisitInput) {
  const any = user.permissions.has("visit.preregister.any");
  let hostId = input.hostEmployeeId ?? null;
  if (!any) {
    hostId = await myEmployeeId(user.id);
    if (!hostId) throw new VisitError("Tu usuario no está ligado a un empleado; pide al administrador que lo vincule.");
  }
  if (!hostId) throw new VisitError("Selecciona al anfitrión.");
  const host = await prisma.employee.findFirst({ where: { id: hostId, deletedAt: null, status: "ACTIVE" } });
  if (!host) throw new VisitError("El anfitrión no está activo.");

  const site = await prisma.site.findFirst({ where: { id: input.siteId, deletedAt: null, active: true } });
  if (!site) throw new VisitError("Sitio inválido.");
  if (any && !(await siteAllowed(user, site.id, "visit"))) throw new VisitError("No tienes acceso a ese sitio.");
  if (!any && host.siteId !== site.id && user.siteIds !== null && !user.siteIds.includes(site.id)) {
    throw new VisitError("Solo puedes recibir visitas en tu sitio.");
  }
  await assertSiteActions(user, site.id, "visits.create");

  const scheduledStart = localToUtc(input.date, input.start, site.timezone);
  const scheduledEnd = localToUtc(input.date, input.end, site.timezone);
  if (scheduledEnd.getTime() < Date.now()) throw new VisitError("El horario de la visita ya pasó.");
  if (scheduledStart.getTime() > Date.now() + 90 * 86_400_000) throw new VisitError("Solo se pueden programar visitas con hasta 90 días de anticipación.");

  const company = input.companyId ? await prisma.company.findFirst({ where: { id: input.companyId, deletedAt: null } }) : null;
  const token = randomBytes(16).toString("hex");

  const visit = await prisma.$transaction(async (tx) => {
    const v = await tx.visit.create({
      data: {
        siteId: site.id,
        hostEmployeeId: host.id,
        createdById: user.id,
        visitorName: input.visitorName.trim(),
        visitorEmail: input.visitorEmail || null,
        companyId: company?.id ?? null,
        visitorCompanyName: company ? null : input.visitorCompanyName?.trim() || null,
        reasonId: input.reasonId || null,
        scheduledStart,
        scheduledEnd,
        qrToken: token,
        qrSigned: true,
        notes: input.notes?.trim() || null,
      },
    });
    await writeAudit(
      { userId: user.id, action: "VISIT_CREATE", entityType: "Visit", entityId: v.id, after: { ...v, qrToken: "[oculto]" } },
      tx,
    );
    return v;
  });

  if (visit.visitorEmail) {
    const qr = await QRCode.toBuffer(visitQrPayload(visit), { margin: 1, width: 320, errorCorrectionLevel: "M" });
    const when = `${formatSiteDateTime(scheduledStart, site.timezone)}–${formatSiteTime(scheduledEnd, site.timezone)}`;
    sendMailInBackground({
      to: visit.visitorEmail,
      subject: `Tu cita en ${site.name}: ${when}`,
      text: `Hola ${visit.visitorName}:\n\nTienes una cita con ${host.fullName} en ${site.name} (${site.address ?? ""}) el ${when}.\nPresenta el código QR adjunto y una identificación oficial en caseta.\n\nSCA · Control de Accesos`,
      html: `<p>Hola ${escapeHtml(visit.visitorName)}:</p><p>Tienes una cita con <b>${escapeHtml(host.fullName)}</b> en <b>${escapeHtml(site.name)}</b> el <b>${when}</b>.</p><p>Presenta este código QR y una identificación oficial en caseta:</p><p><img src="cid:qr" width="240" height="240" alt="QR de acceso"/></p><p>SCA · Control de Accesos</p>`,
      attachments: [{ filename: "cita-qr.png", content: qr, cid: "qr", contentType: "image/png" }],
    });
  }
  return visit;
}

export async function cancelVisit(user: CurrentUser, visitId: string) {
  const scope = await visitScope(user);
  const v = await prisma.visit.findFirst({ where: { AND: [{ id: visitId }, scope] } });
  if (!v) throw new VisitError("No se encontró la cita.");
  if (v.status !== "SCHEDULED") throw new VisitError("Solo se pueden cancelar citas programadas.");
  await prisma.$transaction(async (tx) => {
    await tx.visit.update({ where: { id: v.id }, data: { status: "CANCELLED" } });
    await writeAudit({ userId: user.id, action: "VISIT_CANCEL", entityType: "Visit", entityId: v.id, before: { status: v.status }, after: { status: "CANCELLED" } }, tx);
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

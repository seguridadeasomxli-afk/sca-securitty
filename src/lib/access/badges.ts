import "server-only";
import { prisma } from "@/lib/db";
import { currentRequestId, log } from "@/lib/log";
import { onceWithin, rateLimit } from "@/lib/rate-limit";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import { parseBadgeQr, verifyBadgeSignature, verifyVisitSignature, type VisitSigFields } from "@/lib/security/signed-codes";

/**
 * Resolución de gafetes y QR de cita con verificación en línea (SEC-023, D-S24).
 * Gafete firmado: firma válida + empleado vigente + versión actual. Gafete heredado (código
 * impreso sin firma): se acepta salvo `SCA_BADGE_REQUIRE_SIGNED=true`. El número de empleado
 * tecleado sigue valiendo (identificación visual por el oficial).
 */

/** Códigos falsos o revocados por sitio que disparan alerta (en 10 min). */
export const FORGED_THRESHOLD = 3;
const FORGED_WINDOW = 10 * 60;

export const requireSignedBadges = () => process.env.SCA_BADGE_REQUIRE_SIGNED === "true";

export type CodeKind = "visit-forged" | "badge-forged" | "badge-revoked" | "badge-unsigned";

export async function recordForgedCode(siteId: string | null, kind: CodeKind, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const scope = siteId ?? "global";
    log.warn("security.forged_code", { requestId: await currentRequestId(), siteId, kind, ...detail });
    if (kind === "badge-unsigned") return; // política, no ataque: solo bitácora
    const r = await rateLimit(`forged:${scope}`, FORGED_THRESHOLD - 1, FORGED_WINDOW);
    if (!r.allowed && (await onceWithin(`forged-alert:${scope}`, FORGED_WINDOW))) {
      await raiseSecurityAlert({
        type: "FORGED_CODE",
        severity: "HIGH",
        title: "Códigos QR falsos o revocados presentados en caseta",
        details: { siteId, lastKind: kind, threshold: FORGED_THRESHOLD, windowMinutes: FORGED_WINDOW / 60, ...detail },
        dedupeKey: `forged:${scope}`,
      });
    }
  } catch (e) {
    log.error("security.anomaly_failed", { err: e });
  }
}

export type EmployeeCodeResult = { employeeId: string } | { error: string } | null;

/**
 * Empleado que corresponde a un código escaneado o tecleado. `null` si el código no es de
 * empleado (para seguir buscando otras cosas); `{ error }` si es un gafete inválido.
 */
export async function resolveEmployeeCode(raw: string, siteId: string | null): Promise<EmployeeCodeResult> {
  const code = raw.trim();
  if (code.startsWith("SCA-GAFETE:")) {
    const b = parseBadgeQr(code);
    if (!b || !verifyBadgeSignature(b)) {
      await recordForgedCode(siteId, "badge-forged");
      return { error: "Gafete no válido. Verifica la identidad del portador con seguridad." };
    }
    const emp = await prisma.employee.findFirst({ where: { id: b.employeeId, deletedAt: null }, select: { id: true, badgeVersion: true } });
    if (!emp) return { error: "Gafete no válido. Verifica la identidad del portador con seguridad." };
    if (emp.badgeVersion !== b.version) {
      await recordForgedCode(siteId, "badge-revoked", { employeeId: emp.id, presented: b.version, current: emp.badgeVersion });
      return { error: "Este gafete fue reemplazado y ya no es válido. Retenlo y avisa a seguridad." };
    }
    return { employeeId: emp.id };
  }
  const byNumber = await prisma.employee.findFirst({
    where: { deletedAt: null, employeeNumber: { equals: code, mode: "insensitive" } },
    select: { id: true },
  });
  if (byNumber) return { employeeId: byNumber.id };
  const byBadge = await prisma.employee.findFirst({
    where: { deletedAt: null, badgeCode: { equals: code, mode: "insensitive" } },
    select: { id: true },
  });
  if (!byBadge) return null;
  if (requireSignedBadges()) {
    await recordForgedCode(siteId, "badge-unsigned", { employeeId: byBadge.id });
    return { error: "Gafete anterior sin firma: ya no se acepta. Pide la reimpresión; mientras, escribe el número de empleado." };
  }
  return { employeeId: byBadge.id };
}

/** Verifica la firma del QR de una cita; las citas previas a SEC-023 (`qrSigned=false`) no la exigen. */
export async function visitSignatureOk(v: VisitSigFields & { qrSigned: boolean; id: string }, sig: string | null, siteId: string): Promise<boolean> {
  if (sig === null) return !v.qrSigned;
  if (verifyVisitSignature(v, sig)) return true;
  await recordForgedCode(siteId, "visit-forged", { visitId: v.id });
  return false;
}

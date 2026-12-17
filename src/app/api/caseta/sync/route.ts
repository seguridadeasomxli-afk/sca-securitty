import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { AccessError, registerEmployeeEntry, registerEmployeeExit, registerExit, registerExternalEntry } from "@/lib/access/service";
import { employeeEntrySchema, exitSchema, externalEntrySchema, fieldErrors } from "@/lib/access/schemas";
import { ForbiddenError } from "@/lib/auth/session";
import { EvidenceError } from "@/lib/storage";
import { ModuleDisabledError } from "@/lib/modules/guards";
import { isSameOrigin } from "@/lib/csrf";
import { activeDevice, capturedDuringOutage, markDeviceSeen, SYNC_GRACE_MS, SYNC_REVIEW_MS, verifySignedRequest } from "@/lib/auth/devices";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import { BODY_LIMITS, quotaResponse, readBodyLimited } from "@/lib/security/limits";
import { writeAudit } from "@/lib/audit";
import { capturedAtError, OFFLINE_KINDS } from "@/lib/offline/rules";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { denied, recordStatus } from "@/lib/security/anomalies";
import { log } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const envelope = z.object({
  kind: z.enum(OFFLINE_KINDS),
  userId: z.string().min(1).max(40),
  capturedAt: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
});

const employeeExitSchema = z.object({ clientId: z.string().uuid(), checkpointId: z.string().min(1).max(40), code: z.string().trim().min(1).max(80) });

const PERMISSION: Record<z.infer<typeof envelope>["kind"], PermissionKey> = {
  employeeEntry: "access.entry.create",
  externalEntry: "access.entry.create",
  employeeExit: "access.exit.create",
  exit: "access.exit.create",
};

/** Respuestas: ok (sincronizado), conflict (no se puede aplicar; lo revisa el guardia), retry (error temporal). */
function conflict(error: string, fields?: Record<string, string>) {
  return NextResponse.json({ status: "conflict", error, fields }, { status: 200 });
}

/**
 * Sincroniza un registro de la cola sin conexión de la caseta (D-048). Idempotente por
 * clientId: reenviar el mismo registro devuelve el resultado original sin duplicar.
 *
 * SEC-022 (D-S03, D-S15): solo desde una tableta registrada, con la petición firmada por su
 * llave no extraíble, y una hora de captura retrasada solo se acepta si cae dentro de un corte
 * de conexión real de esa tableta. Retrasos de más de 15 min generan revisión del supervisor.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return denied(403, { status: "conflict", error: "Origen no permitido." });
  const user = await getCurrentUser();
  if (!user) return denied(401, { status: "auth", error: "Inicia sesión para sincronizar." });
  const device = await activeDevice(user.deviceId);
  if (!device) return denied(403, { status: "device", error: "Solo una tableta registrada puede sincronizar registros sin conexión." });
  const limited = await quotaResponse(`device:${device.id}`, "sync");
  if (limited) return limited;
  const raw = await readBodyLimited(req, BODY_LIMITS.sync); // corta el flujo, no lo carga entero
  if (raw === null) return conflict("Registro demasiado grande.");
  if (!verifySignedRequest(device, req.headers, "POST", "/api/caseta/sync", raw)) {
    return denied(403, { status: "device", error: "Firma de la tableta inválida o vencida." });
  }
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    /* formato inválido */
  }
  const parsed = envelope.safeParse(json);
  if (!parsed.success) return conflict("Registro con formato inválido.");
  const { kind, userId, capturedAt, payload } = parsed.data;
  if (userId !== user.id) return NextResponse.json({ status: "user", error: "El registro lo capturó otro usuario." }, { status: 409 });
  if (!user.permissions.has(PERMISSION[kind])) return conflict("Ya no tienes permiso para este registro.");
  const now = Date.now();
  const at = new Date(capturedAt);
  const tooOld = capturedAtError(at, new Date(now));
  if (tooOld) return conflict(tooOld);
  // El contacto actual cierra el corte en curso (si lo hubo) antes de validar la hora
  await markDeviceSeen(device.id, now);
  const delayMs = now - at.getTime();
  if (delayMs > SYNC_GRACE_MS && !(await capturedDuringOutage(device.id, at))) {
    await writeAudit({ userId: user.id, action: "OFFLINE_SYNC", entityType: "Device", entityId: device.id, after: { kind, capturedAt, rejected: "no_outage", delayMinutes: Math.round(delayMs / 60_000) } });
    return conflict("La hora de captura no coincide con un corte de conexión de esta tableta; captura el registro de nuevo con la hora actual.");
  }
  const opts = { capturedAt: at };
  const review = async (recordId: string | undefined) => {
    if (delayMs <= SYNC_REVIEW_MS) return;
    await raiseSecurityAlert({
      type: "OFFLINE_SYNC_REVIEW",
      severity: "MEDIUM",
      title: `Registro sin conexión con ${Math.round(delayMs / 60_000)} min de retraso (${device.name}): revisar`,
      details: { deviceId: device.id, userId: user.id, username: user.username, kind, capturedAt, syncedAt: new Date(now).toISOString(), recordId },
      dedupeKey: `offline-sync:${device.id}:${recordId ?? capturedAt}`,
    });
  };

  try {
    if (kind === "employeeEntry" || kind === "externalEntry") {
      const schema = kind === "employeeEntry" ? employeeEntrySchema : externalEntrySchema;
      const p = schema.safeParse(payload);
      if (!p.success) return conflict("Datos incompletos.", fieldErrors(p.error));
      const r =
        kind === "employeeEntry"
          ? await registerEmployeeEntry(user, p.data as z.infer<typeof employeeEntrySchema>, opts)
          : await registerExternalEntry(user, p.data as z.infer<typeof externalEntrySchema>, opts);
      if (r.status === "ok") {
        await review(r.recordId);
        return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
      }
      if (r.status === "denied") return conflict(`Acceso negado: ${r.reasons.join("; ")}`);
      return conflict(r.reasons.join("; "));
    }
    if (kind === "employeeExit") {
      const p = employeeExitSchema.safeParse(payload);
      if (!p.success) return conflict("Datos incompletos.");
      const r = await registerEmployeeExit(user, p.data.checkpointId, p.data.code, { ...opts, clientId: p.data.clientId });
      await review(r.recordId);
      return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
    }
    const p = exitSchema.safeParse(payload);
    if (!p.success || !p.data.clientId) return conflict("Datos incompletos.");
    const r = await registerExit(user, p.data, opts);
    await review(r.recordId);
    return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
  } catch (e) {
    // Módulo desactivado a la hora de captura (D-062): conflicto definitivo, no se reintenta
    if (e instanceof ModuleDisabledError) return conflict(e.message);
    if (e instanceof AccessError || e instanceof ForbiddenError || e instanceof EvidenceError) return conflict(e.message);
    log.error("sync.unexpected", { requestId: req.headers.get("x-request-id") ?? undefined, userId: user.id, deviceId: device.id, kind, err: e });
    void recordStatus("error");
    return NextResponse.json({ status: "retry", error: "Error temporal del servidor." }, { status: 503 });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { AccessError, registerEmployeeEntry, registerEmployeeExit, registerExit, registerExternalEntry } from "@/lib/access/service";
import { employeeEntrySchema, exitSchema, externalEntrySchema, fieldErrors } from "@/lib/access/schemas";
import { ForbiddenError } from "@/lib/auth/session";
import { EvidenceError } from "@/lib/storage";
import { isSameOrigin } from "@/lib/csrf";
import { capturedAtError, OFFLINE_KINDS } from "@/lib/offline/rules";
import type { PermissionKey } from "@/lib/rbac/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const envelope = z.object({
  kind: z.enum(OFFLINE_KINDS),
  userId: z.string().min(1).max(40),
  capturedAt: z.string().datetime(),
  payload: z.record(z.unknown()),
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
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ status: "conflict", error: "Origen no permitido." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ status: "auth", error: "Inicia sesión para sincronizar." }, { status: 401 });
  const parsed = envelope.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return conflict("Registro con formato inválido.");
  const { kind, userId, capturedAt, payload } = parsed.data;
  if (userId !== user.id) return NextResponse.json({ status: "user", error: "El registro lo capturó otro usuario." }, { status: 409 });
  if (!user.permissions.has(PERMISSION[kind])) return conflict("Ya no tienes permiso para este registro.");
  const at = new Date(capturedAt);
  const tooOld = capturedAtError(at, new Date());
  if (tooOld) return conflict(tooOld);
  const opts = { capturedAt: at };

  try {
    if (kind === "employeeEntry" || kind === "externalEntry") {
      const schema = kind === "employeeEntry" ? employeeEntrySchema : externalEntrySchema;
      const p = schema.safeParse(payload);
      if (!p.success) return conflict("Datos incompletos.", fieldErrors(p.error));
      const r =
        kind === "employeeEntry"
          ? await registerEmployeeEntry(user, p.data as z.infer<typeof employeeEntrySchema>, opts)
          : await registerExternalEntry(user, p.data as z.infer<typeof externalEntrySchema>, opts);
      if (r.status === "ok") return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
      if (r.status === "denied") return conflict(`Acceso negado: ${r.reasons.join("; ")}`);
      return conflict(r.reasons.join("; "));
    }
    if (kind === "employeeExit") {
      const p = employeeExitSchema.safeParse(payload);
      if (!p.success) return conflict("Datos incompletos.");
      const r = await registerEmployeeExit(user, p.data.checkpointId, p.data.code, { ...opts, clientId: p.data.clientId });
      return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
    }
    const p = exitSchema.safeParse(payload);
    if (!p.success || !p.data.clientId) return conflict("Datos incompletos.");
    const r = await registerExit(user, p.data, opts);
    return NextResponse.json({ status: "ok", message: r.message, warnings: r.warnings, recordId: r.recordId });
  } catch (e) {
    if (e instanceof AccessError || e instanceof ForbiddenError || e instanceof EvidenceError) return conflict(e.message);
    console.error("[sync]", e);
    return NextResponse.json({ status: "retry", error: "Error temporal del servidor." }, { status: 503 });
  }
}

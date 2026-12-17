import { unstable_rethrow } from "next/navigation";
import { ForbiddenError } from "@/lib/auth/session";
import { AccessError } from "@/lib/access/service";
import { EvidenceError } from "@/lib/storage";
import { ModuleDisabledError } from "@/lib/modules/guards";
import { requirePermission, type CurrentUser } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { enforceQuota, QuotaError, type QuotaName } from "@/lib/security/limits";
import { currentRequestId, log, shortRef } from "@/lib/log";
import { recordStatus } from "@/lib/security/anomalies";

export type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

/**
 * Convierte errores esperados en mensajes para la caseta; los inesperados se registran (JSON,
 * enmascarados, con ID de correlación) y el mensaje lleva una referencia para buscarlos.
 */
export async function failure(e: unknown): Promise<{ ok: false; error: string }> {
  unstable_rethrow(e); // redirect()/notFound() (p. ej. reautenticación) no son errores
  if (e instanceof AccessError || e instanceof ForbiddenError || e instanceof EvidenceError || e instanceof QuotaError || e instanceof ModuleDisabledError) return { ok: false, error: e.message };
  const requestId = await currentRequestId();
  log.error("action.unexpected", { requestId, err: e });
  void recordStatus("error");
  const ref = shortRef(requestId);
  return { ok: false, error: `Ocurrió un error inesperado. Intenta de nuevo o avisa al supervisor${ref ? ` (ref. ${ref})` : ""}.` };
}

/** Permiso + cuota por usuario (SEC-027): búsquedas y registros de caseta. */
export async function requireWithQuota(permission: PermissionKey, quota: QuotaName): Promise<CurrentUser> {
  const user = await requirePermission(permission);
  await enforceQuota(user.id, quota);
  return user;
}

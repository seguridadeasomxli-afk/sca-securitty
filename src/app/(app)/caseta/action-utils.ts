import { unstable_rethrow } from "next/navigation";
import { ForbiddenError } from "@/lib/auth/session";
import { AccessError } from "@/lib/access/service";
import { EvidenceError } from "@/lib/storage";
import { requirePermission, type CurrentUser } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { enforceQuota, QuotaError, type QuotaName } from "@/lib/security/limits";

export type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

/** Convierte errores esperados en mensajes para la caseta; los inesperados se registran. */
export function failure(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e); // redirect()/notFound() (p. ej. reautenticación) no son errores
  if (e instanceof AccessError || e instanceof ForbiddenError || e instanceof EvidenceError || e instanceof QuotaError) return { ok: false, error: e.message };
  console.error("[caseta]", e);
  return { ok: false, error: "Ocurrió un error inesperado. Intenta de nuevo o avisa al supervisor." };
}

/** Permiso + cuota por usuario (SEC-027): búsquedas y registros de caseta. */
export async function requireWithQuota(permission: PermissionKey, quota: QuotaName): Promise<CurrentUser> {
  const user = await requirePermission(permission);
  await enforceQuota(user.id, quota);
  return user;
}

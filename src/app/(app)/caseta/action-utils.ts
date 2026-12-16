import { unstable_rethrow } from "next/navigation";
import { ForbiddenError } from "@/lib/auth/session";
import { AccessError } from "@/lib/access/service";
import { EvidenceError } from "@/lib/storage";

export type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string> };

/** Convierte errores esperados en mensajes para la caseta; los inesperados se registran. */
export function failure(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e); // redirect()/notFound() (p. ej. reautenticación) no son errores
  if (e instanceof AccessError || e instanceof ForbiddenError || e instanceof EvidenceError) return { ok: false, error: e.message };
  console.error("[caseta]", e);
  return { ok: false, error: "Ocurrió un error inesperado. Intenta de nuevo o avisa al supervisor." };
}

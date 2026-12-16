import { prisma, withSiteScope } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { onceWithin } from "@/lib/rate-limit";
import { watermarkImage } from "@/lib/security/watermark";
import { getObject, verifyEvidenceSignature } from "@/lib/storage";
import { deniedText, siteAllowed } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Evidencias que llevan marca de agua con quién y cuándo las vio. */
const WATERMARKED = new Set(["ID_PHOTO", "DOCUMENT"]);
/** Una vista por usuario y evidencia por hora queda en bitácora (las miniaturas se repiten). */
const AUDIT_DEDUPE_SECONDS = 60 * 60;

/**
 * Sirve una evidencia (D-023, SEC-014): sesión completa, URL firmada vigente **para este
 * usuario**, y el sitio de la evidencia dentro de su alcance. La vista queda auditada.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("e"));
  const sig = url.searchParams.get("s") ?? "";
  const user = await getCurrentUser();
  if (!user) return deniedText(401, "No autorizado");
  if (!verifyEvidenceSignature(id, user.id, exp, sig)) return deniedText(403, "Enlace vencido o inválido");

  const ev = await prisma.evidence.findUnique({ where: { id } });
  if (!ev || ev.purgedAt) return new Response("No encontrado", { status: 404 });
  // Sin sitio solo la ve quien tiene alcance global
  if (ev.siteId ? !(await siteAllowed(user, ev.siteId, "evidence")) : user.siteIds !== null) return new Response("No encontrado", { status: 404 });
  // Segunda barrera (SEC-030): la fila se relee con el alcance del usuario; RLS la oculta si es de otro sitio.
  const scoped = await withSiteScope(user.siteIds, () => prisma.evidence.findUnique({ where: { id }, select: { id: true } }));
  if (!scoped) return new Response("No encontrado", { status: 404 });

  let bytes: Uint8Array;
  try {
    bytes = await getObject(ev.objectKey);
  } catch {
    return new Response("Archivo no disponible", { status: 404 });
  }
  const marked = WATERMARKED.has(ev.kind) && ev.mimeType.startsWith("image/");
  if (marked) bytes = await watermarkImage(bytes, `SCA ${user.username} ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);

  if (await onceWithin(`evidence-view:${user.id}:${id}`, AUDIT_DEDUPE_SECONDS)) {
    await writeAudit({ userId: user.id, action: "EVIDENCE_VIEW", entityType: "Evidence", entityId: id, after: { kind: ev.kind, entityType: ev.entityType, entityId: ev.entityId } });
  }
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": marked ? "image/jpeg" : ev.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": marked ? "private, no-store" : "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}

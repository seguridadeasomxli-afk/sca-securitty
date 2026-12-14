import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getObject, verifyEvidenceSignature } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Sirve una evidencia: requiere sesión activa y URL firmada vigente (D-023). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("e"));
  const sig = url.searchParams.get("s") ?? "";
  const user = await getCurrentUser();
  if (!user) return new Response("No autorizado", { status: 401 });
  if (!verifyEvidenceSignature(id, exp, sig)) return new Response("Enlace vencido o inválido", { status: 403 });

  const ev = await prisma.evidence.findUnique({ where: { id } });
  if (!ev || ev.purgedAt) return new Response("No encontrado", { status: 404 });
  try {
    const bytes = await getObject(ev.objectKey);
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": ev.mimeType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=60",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return new Response("Archivo no disponible", { status: 404 });
  }
}

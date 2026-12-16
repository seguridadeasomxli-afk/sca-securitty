import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { recentAuthRedirect } from "@/lib/auth/reauth";
import { quotaResponse } from "@/lib/security/limits";
import { writeAudit } from "@/lib/audit";
import { exportPersonData, PrivacyError } from "@/lib/privacy/arco";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Exportación de los datos personales de un titular (derecho de acceso ARCO), en JSON. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!user.permissions.has("privacy.manage")) return denied(403, { error: "Sin permiso" });
  const stepUp = recentAuthRedirect(user, req);
  if (stepUp) return stepUp;
  const limited = await quotaResponse(user.id, "export");
  if (limited) return limited;
  const { id } = await params;
  try {
    const data = await exportPersonData(id);
    await writeAudit({ userId: user.id, action: "EXPORT", entityType: "Person", entityId: id, after: { kind: "arco", records: data.accesos.length } });
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="datos-personales-${id}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof PrivacyError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}

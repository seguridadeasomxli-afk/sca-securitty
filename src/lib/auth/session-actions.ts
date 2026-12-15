"use server";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "./session";
import { revokeSession, revokeUserSessions } from "./sessions";

/** Cierra una sesión propia (otro equipo). SEC-006. */
export async function revokeMySessionAction(formData: FormData) {
  const user = await requireSessionUser();
  const id = String(formData.get("id") ?? "");
  const s = await prisma.userSession.findFirst({ where: { id, userId: user.id, revokedAt: null } });
  if (s) {
    await revokeSession(s.id, "user");
    await writeAudit({ userId: user.id, action: "SESSIONS_REVOKE", entityType: "User", entityId: user.id, after: { count: 1, current: s.id === user.sid } });
  }
  redirect(s?.id === user.sid ? "/login?motivo=salida" : "/perfil?sesiones=cerrada#sesiones");
}

/** «Cerrar todas las demás». */
export async function revokeOtherSessionsAction() {
  const user = await requireSessionUser();
  const n = await revokeUserSessions(user.id, "user", user.sid);
  await writeAudit({ userId: user.id, action: "SESSIONS_REVOKE", entityType: "User", entityId: user.id, after: { count: n, othersOnly: true } });
  redirect(`/perfil?sesiones=${n}#sesiones`);
}

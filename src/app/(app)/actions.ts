"use server";
import { signOut } from "@/lib/auth/auth";
import { getSessionUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { revokeSession } from "@/lib/auth/sessions";

export async function logoutAction(reason?: "inactividad" | "salida") {
  const user = await getSessionUser();
  // SEC-006: la sesión del servidor queda revocada aunque alguien conserve la cookie
  if (user?.sid) await revokeSession(user.sid, reason === "inactividad" ? "idle" : "logout");
  if (user) {
    await writeAudit({
      userId: user.id,
      action: "LOGOUT",
      entityType: "User",
      entityId: user.id,
      after: { reason: reason ?? "salida" },
    });
  }
  await signOut({ redirectTo: `/login?motivo=${reason ?? "salida"}` });
}

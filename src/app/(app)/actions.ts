"use server";
import { signOut } from "@/lib/auth/auth";
import { getCurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";

export async function logoutAction(reason?: "inactividad" | "salida") {
  const user = await getCurrentUser();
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

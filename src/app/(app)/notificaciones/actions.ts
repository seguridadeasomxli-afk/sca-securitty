"use server";
import { revalidatePath } from "next/cache";
import { ForbiddenError, requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { AccessError, confirmHostArrival } from "@/lib/access/service";
import { currentRequestId, log } from "@/lib/log";

export async function confirmArrivalAction(recordId: string): Promise<{ error?: string }> {
  try {
    const user = await requirePermission();
    await confirmHostArrival(user, recordId);
    revalidatePath("/notificaciones");
    return {};
  } catch (e) {
    if (e instanceof AccessError || e instanceof ForbiddenError) return { error: e.message };
    log.error("notifications.unexpected", { requestId: await currentRequestId(), err: e });
    return { error: "No se pudo confirmar." };
  }
}

export async function markAllReadAction(): Promise<void> {
  const user = await requirePermission();
  await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/notificaciones");
}

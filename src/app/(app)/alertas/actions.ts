"use server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { acknowledgeAlert, releaseCargoRemotely, resolveAlert } from "@/lib/alerts/service";
import { failure, type ActionResult } from "../caseta/action-utils";

const id = z.string().min(1).max(40);

export async function acknowledgeAlertAction(alertId: string): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("alerts.manage");
    return { ok: true, ...(await acknowledgeAlert(user, id.parse(alertId))) };
  } catch (e) {
    return failure(e);
  }
}

const resolveSchema = z.object({ alertId: id, resolution: z.string().trim().min(5, "Describe la resolución (mínimo 5 caracteres).").max(1000) });

export async function resolveAlertAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("alerts.manage");
    const p = resolveSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]!.message };
    return { ok: true, ...(await resolveAlert(user, p.data.alertId, p.data.resolution)) };
  } catch (e) {
    return failure(e);
  }
}

const releaseSchema = z.object({ alertId: id, justification: z.string().trim().min(10, "La justificación debe tener al menos 10 caracteres.").max(1000) });

export async function releaseCargoAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("seal.release");
    await requireRecentAuth(user);
    const p = releaseSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]!.message };
    return { ok: true, ...(await releaseCargoRemotely(user, p.data.alertId, p.data.justification)) };
  } catch (e) {
    return failure(e);
  }
}

"use server";
import { requirePermission } from "@/lib/auth/session";
import { fieldErrors } from "@/lib/access/schemas";
import { handoverSchema, shiftLogSchema } from "@/lib/shift/schemas";
import { addShiftLog, registerHandover } from "@/lib/shift/service";
import { failure, type ActionResult } from "../action-utils";

export async function shiftLogAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("shift.log");
    const parsed = shiftLogSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, id: await addShiftLog(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function handoverAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("shift.handover");
    const parsed = handoverSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, id: await registerHandover(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

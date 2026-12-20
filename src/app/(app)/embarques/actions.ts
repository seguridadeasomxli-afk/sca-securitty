"use server";
import { fieldErrors } from "@/lib/access/schemas";
import { dockCallCancelSchema, dockCallChangeSchema, dockCallRequestSchema } from "@/lib/pension/schemas";
import { cancelDockCall, changeDockCall, requestDockCall, type DockCallResult } from "@/lib/pension/dock-calls";
import { failure, type ActionResult, requireWithQuota } from "../caseta/action-utils";

export async function requestDockCallAction(input: unknown): Promise<ActionResult<{ result: DockCallResult }>> {
  try {
    const user = await requireWithQuota("dockcall.request", "write");
    const parsed = dockCallRequestSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await requestDockCall(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function changeDockCallAction(input: unknown): Promise<ActionResult<{ result: DockCallResult }>> {
  try {
    const user = await requireWithQuota("dockcall.request", "write");
    const parsed = dockCallChangeSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await changeDockCall(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function cancelDockCallAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requireWithQuota("dockcall.request", "write");
    const parsed = dockCallCancelSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, ...(await cancelDockCall(user, parsed.data)) };
  } catch (e) {
    return failure(e);
  }
}

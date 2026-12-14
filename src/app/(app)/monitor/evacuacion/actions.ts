"use server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { addLateEntries, checkMuster, closeMuster, startMuster } from "@/lib/muster/service";
import { failure, type ActionResult } from "../../caseta/action-utils";

const id = z.string().min(1).max(40);

export async function startMusterAction(siteId: string): Promise<ActionResult<{ musterId: string }>> {
  try {
    const user = await requirePermission("muster.run");
    const r = await startMuster(user, id.parse(siteId));
    return { ok: true, musterId: r.musterId };
  } catch (e) {
    return failure(e);
  }
}

export async function checkMusterAction(musterId: string, checkId: string, status: "PENDING" | "PRESENT" | "MISSING"): Promise<ActionResult<object>> {
  try {
    const user = await requirePermission("muster.run");
    await checkMuster(user, id.parse(musterId), id.parse(checkId), z.enum(["PENDING", "PRESENT", "MISSING"]).parse(status));
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function addLateEntriesAction(musterId: string): Promise<ActionResult<{ added: number }>> {
  try {
    const user = await requirePermission("muster.run");
    return { ok: true, added: await addLateEntries(user, id.parse(musterId)) };
  } catch (e) {
    return failure(e);
  }
}

export async function closeMusterAction(musterId: string, notes: string): Promise<ActionResult<object>> {
  try {
    const user = await requirePermission("muster.run");
    await closeMuster(user, id.parse(musterId), z.string().max(2000).parse(notes));
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

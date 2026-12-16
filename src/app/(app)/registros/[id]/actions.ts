"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { prisma } from "@/lib/db";
import { requestAmendment, reviewAmendment } from "@/lib/access/amendments";
import type { AmendableState } from "@/lib/access/amendment-rules";
import { AccessError } from "@/lib/access/service";
import { localToUtc } from "@/lib/time";

function back(id: string, params: Record<string, string>): never {
  redirect(`/registros/${id}?${new URLSearchParams(params).toString()}#enmiendas`);
}

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export async function requestAmendmentAction(formData: FormData) {
  const user = await requirePermission("record.edit.closed");
  const id = String(formData.get("id") ?? "");
  const rec = await prisma.accessRecord.findFirst({ where: { id }, select: { site: { select: { timezone: true } } } });
  if (!rec) back(id, { error: "Registro no encontrado." });
  const tz = rec.site.timezone;
  const requested: Partial<AmendableState> = {};
  const toUtc = (v: FormDataEntryValue | null) => (typeof v === "string" && LOCAL.test(v) ? localToUtc(v.slice(0, 10), v.slice(11, 16), tz).toISOString() : undefined);
  const entry = toUtc(formData.get("entryAt"));
  const exit = toUtc(formData.get("exitAt"));
  if (entry) requested.entryAt = entry;
  if (exit) requested.exitAt = exit;
  const badge = formData.get("badgeReturned");
  if (badge === "si" || badge === "no") requested.badgeReturned = badge === "si";
  const company = formData.get("companySnapshot");
  if (typeof company === "string") requested.companySnapshot = company.trim().slice(0, 200) || null;
  const notes = formData.get("notes");
  if (typeof notes === "string") requested.notes = notes.trim().slice(0, 1000) || null;
  try {
    await requestAmendment(user, id, requested, String(formData.get("justification") ?? ""));
  } catch (e) {
    if (e instanceof AccessError) back(id, { error: e.message });
    throw e;
  }
  revalidatePath(`/registros/${id}`);
  back(id, { ok: "Enmienda solicitada: otra persona con permiso debe autorizarla." });
}

export async function reviewAmendmentAction(formData: FormData) {
  const user = await requirePermission("record.edit.closed");
  await requireRecentAuth(user);
  const id = String(formData.get("recordId") ?? "");
  const approve = formData.get("decision") === "approve";
  try {
    await reviewAmendment(user, String(formData.get("amendmentId") ?? ""), approve, String(formData.get("note") ?? "").slice(0, 500) || undefined);
  } catch (e) {
    if (e instanceof AccessError) back(id, { error: e.message });
    throw e;
  }
  revalidatePath(`/registros/${id}`);
  back(id, { ok: approve ? "Enmienda autorizada y aplicada." : "Enmienda rechazada." });
}

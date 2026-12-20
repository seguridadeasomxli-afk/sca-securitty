"use server";
import { fieldErrors } from "@/lib/access/schemas";
import { resolveCheckpoint } from "@/lib/access/service";
import { driverLookup, tractorLookup, trailerLookup, type DriverLookup } from "@/lib/cargo/queries";
import { screenCargo } from "@/lib/cargo/service";
import { pensionArrivalSchema, pensionLeaveSchema } from "@/lib/pension/schemas";
import { departPensionToPlant, notifyDockCall, registerPensionArrival, registerPensionLeave, type PensionArrivalResult } from "@/lib/pension/service";
import { normalizePlate } from "@/lib/vehicles/rules";
import { failure, type ActionResult, requireWithQuota } from "../action-utils";

export async function pensionDriverLookupAction(license: string): Promise<DriverLookup | null> {
  await requireWithQuota("pension.entry.create", "search");
  return driverLookup(license.slice(0, 30));
}

export async function pensionTractorLookupAction(term: string) {
  await requireWithQuota("pension.entry.create", "search");
  return tractorLookup(term.slice(0, 30));
}

export async function pensionTrailerLookupAction(term: string) {
  await requireWithQuota("pension.entry.create", "search");
  return trailerLookup(term.slice(0, 30));
}

/** Revisión previa (lista restringida y vencimientos) mientras el guardia del patio pensión captura. */
export async function pensionPrecheckAction(args: {
  checkpointId: string;
  driverPersonId?: string | null;
  driverName: string;
  licenseNumber: string;
  licenseExpiresAt?: string | null;
  carrierId?: string | null;
  tractorPlate: string;
  trailerPlate?: string | null;
}): Promise<{ warnings: string[]; blocked: boolean }> {
  const user = await requireWithQuota("pension.entry.create", "search");
  const cp = await resolveCheckpoint(user, args.checkpointId);
  const s = await screenCargo({
    siteId: cp.siteId,
    driverPersonId: args.driverPersonId,
    driverName: args.driverName.slice(0, 150),
    licenseNumber: normalizePlate(args.licenseNumber.slice(0, 30)),
    licenseExpiresAt: args.licenseExpiresAt && /^\d{4}-\d{2}-\d{2}$/.test(args.licenseExpiresAt) ? new Date(`${args.licenseExpiresAt}T12:00:00Z`) : null,
    carrierId: args.carrierId,
    tractorPlate: normalizePlate(args.tractorPlate.slice(0, 20)),
    trailerPlate: args.trailerPlate ? normalizePlate(args.trailerPlate.slice(0, 20)) : null,
  });
  const restricted = s.restricted.filter((r) => (args.driverName.trim() || !r.subject.startsWith("Chofer ")) && (args.tractorPlate.trim() || !r.subject.startsWith("Tracto ")));
  const warnings = [
    ...restricted.map((r) => `${r.subject}: ${r.match.level === "BLOCK" ? "LISTA RESTRINGIDA · BLOQUEO TOTAL" : "lista restringida · requiere supervisor"} (por ${r.match.matchedBy}): ${r.match.reason}`),
    ...s.expired.map((e) => `${e.label} vencido`),
    ...(s.carrierSuspended ? ["Transportista suspendida"] : []),
  ];
  return { warnings, blocked: restricted.some((r) => r.match.level === "BLOCK") };
}

export async function pensionArrivalAction(input: unknown): Promise<ActionResult<{ result: PensionArrivalResult }>> {
  try {
    const user = await requireWithQuota("pension.entry.create", "write");
    const parsed = pensionArrivalSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await registerPensionArrival(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function pensionLeaveAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requireWithQuota("pension.entry.create", "write");
    const parsed = pensionLeaveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, ...(await registerPensionLeave(user, parsed.data)) };
  } catch (e) {
    return failure(e);
  }
}

const callInput = (input: unknown): { checkpointId: string; dockCallId: string } | null => {
  const v = input as { checkpointId?: unknown; dockCallId?: unknown } | null;
  if (!v || typeof v.checkpointId !== "string" || typeof v.dockCallId !== "string") return null;
  if (!v.checkpointId || v.checkpointId.length > 40 || !v.dockCallId || v.dockCallId.length > 40) return null;
  return { checkpointId: v.checkpointId, dockCallId: v.dockCallId };
};

export async function notifyDockCallAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requireWithQuota("dockcall.attend", "write");
    const parsed = callInput(input);
    if (!parsed) return { ok: false, error: "Solicitud inválida." };
    return { ok: true, ...(await notifyDockCall(user, parsed)) };
  } catch (e) {
    return failure(e);
  }
}

export async function departPensionAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requireWithQuota("dockcall.attend", "write");
    const parsed = callInput(input);
    if (!parsed) return { ok: false, error: "Solicitud inválida." };
    return { ok: true, ...(await departPensionToPlant(user, parsed)) };
  } catch (e) {
    return failure(e);
  }
}

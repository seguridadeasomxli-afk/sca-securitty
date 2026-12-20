"use server";
import { resolveCheckpoint } from "@/lib/access/service";
import { fieldErrors } from "@/lib/access/schemas";
import { cargoEntrySchema, cargoExitSchema, dockActionSchema, yardLocationSchema } from "@/lib/cargo/schemas";
import { driverLookup, shipmentLookup, tractorLookup, trailerLookup, type DriverLookup } from "@/lib/cargo/queries";
import {
  dockAction,
  registerCargoEntry,
  registerCargoExit,
  screenCargo,
  updateYardLocation,
  type CargoEntryResult,
  type CargoExitResult,
} from "@/lib/cargo/service";
import { normalizePlate } from "@/lib/vehicles/rules";
import { enRouteCallFor } from "@/lib/pension/queries";
import { failure, type ActionResult, requireWithQuota } from "../action-utils";

export async function driverLookupAction(license: string): Promise<DriverLookup | null> {
  await requireWithQuota("cargo.entry.create", "search");
  return driverLookup(license.slice(0, 30));
}

export async function tractorLookupAction(term: string) {
  await requireWithQuota("cargo.entry.create", "search");
  return tractorLookup(term.slice(0, 30));
}

export async function trailerLookupAction(term: string) {
  await requireWithQuota("cargo.entry.create", "search");
  return trailerLookup(term.slice(0, 30));
}

export async function shipmentLookupAction(checkpointId: string, code: string) {
  const user = await requireWithQuota("cargo.entry.create", "search");
  const cp = await resolveCheckpoint(user, checkpointId);
  return shipmentLookup(cp.siteId, code.slice(0, 40));
}

/** ¿La unidad viene llamada desde el patio pensión? (aviso al teclear placas o económico). */
export async function pensionCallLookupAction(checkpointId: string, term: string) {
  const user = await requireWithQuota("cargo.entry.create", "search");
  const cp = await resolveCheckpoint(user, checkpointId);
  return enRouteCallFor(cp.siteId, term.slice(0, 30));
}

/** Revisión previa (lista restringida y vencimientos) mientras el guardia captura. */
export async function cargoPrecheckAction(args: {
  checkpointId: string;
  driverPersonId?: string | null;
  driverName: string;
  licenseNumber: string;
  licenseExpiresAt?: string | null;
  carrierId?: string | null;
  tractorPlate: string;
  trailerPlate?: string | null;
}): Promise<{ warnings: string[]; blocked: boolean }> {
  const user = await requireWithQuota("cargo.entry.create", "search");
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
  const warnings = [
    ...s.restricted.map((r) => `${r.subject}: ${r.match.level === "BLOCK" ? "LISTA RESTRINGIDA · BLOQUEO TOTAL" : "lista restringida · requiere supervisor"} (por ${r.match.matchedBy}): ${r.match.reason}`),
    ...s.expired.map((e) => `${e.label} vencido`),
    ...(s.carrierSuspended ? ["Transportista suspendida"] : []),
  ];
  return { warnings, blocked: s.restricted.some((r) => r.match.level === "BLOCK") };
}

export async function cargoEntryAction(input: unknown): Promise<ActionResult<{ result: CargoEntryResult }>> {
  try {
    const user = await requireWithQuota("cargo.entry.create", "write");
    const parsed = cargoEntrySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await registerCargoEntry(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function dockActionAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requireWithQuota("cargo.entry.create", "write");
    const parsed = dockActionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los sellos capturados.", fields: fieldErrors(parsed.error) };
    return { ok: true, ...(await dockAction(user, parsed.data)) };
  } catch (e) {
    return failure(e);
  }
}

export async function cargoExitAction(input: unknown): Promise<ActionResult<{ result: CargoExitResult }>> {
  try {
    const user = await requireWithQuota("cargo.entry.create", "write");
    const parsed = cargoExitSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await registerCargoExit(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function yardLocationAction(input: unknown): Promise<ActionResult<object>> {
  try {
    const user = await requireWithQuota("cargo.entry.create", "write");
    const parsed = yardLocationSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Ubicación inválida.", fields: fieldErrors(parsed.error) };
    await updateYardLocation(user, parsed.data.yardStayId, parsed.data.location);
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

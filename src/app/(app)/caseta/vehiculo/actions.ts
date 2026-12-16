"use server";
import { resolveEmployeeCode } from "@/lib/access/badges";
import { prisma } from "@/lib/db";
import { matchRestricted } from "@/lib/access/rules";
import { resolveCheckpoint, restrictedRows } from "@/lib/access/service";
import { fieldErrors } from "@/lib/access/schemas";
import { peopleForVehicle, vehicleLookup, type VehicleLookup } from "@/lib/vehicles/queries";
import { normalizePlate } from "@/lib/vehicles/rules";
import { utilityDepartureSchema, utilityReturnSchema, vehicleEntrySchema, vehicleExitSchema } from "@/lib/vehicles/schemas";
import {
  registerUtilityDeparture,
  registerUtilityReturn,
  registerVehicleEntry,
  registerVehicleExit,
  type VehicleEntryResult,
} from "@/lib/vehicles/service";
import { failure, type ActionResult, requireWithQuota } from "../action-utils";

export interface PlateCheck {
  vehicle: VehicleLookup | null;
  warnings: string[];
  blocked: boolean;
  insideSince: string | null;
}

/** Autocompletado por placas + revisión contra lista restringida y entradas abiertas. */
export async function plateCheckAction(checkpointId: string, plateRaw: string): Promise<ActionResult<PlateCheck>> {
  try {
    const user = await requireWithQuota("vehicle.entry.create", "search");
    const cp = await resolveCheckpoint(user, checkpointId);
    const plate = normalizePlate(plateRaw.slice(0, 20));
    if (plate.length < 4) return { ok: true, vehicle: null, warnings: [], blocked: false, insideSince: null };
    const vehicle = await vehicleLookup(plate);
    const restricted = matchRestricted(await restrictedRows(cp.siteId), { siteId: cp.siteId, vehicleId: vehicle?.vehicleId, plate });
    const open = await prisma.vehicleAccess.findFirst({ where: { plate, status: "OPEN", deletedAt: null }, include: { site: true } });
    return {
      ok: true,
      vehicle,
      warnings: restricted.map((m) => `${m.level === "BLOCK" ? "LISTA RESTRINGIDA · BLOQUEO TOTAL" : "Lista restringida · requiere supervisor"} (por ${m.matchedBy}): ${m.reason}`),
      blocked: restricted.some((m) => m.level === "BLOCK"),
      insideSince: open ? `Estas placas ya están dentro de ${open.site.name}.` : null,
    };
  } catch (e) {
    return failure(e);
  }
}

export async function searchInsideAction(checkpointId: string, q: string) {
  const user = await requireWithQuota("vehicle.entry.create", "search");
  const cp = await resolveCheckpoint(user, checkpointId);
  return peopleForVehicle(cp.siteId, q.slice(0, 80));
}

export async function resolveEmployeeAction(code: string): Promise<{ label: string } | { error: string }> {
  await requireWithQuota("vehicle.entry.create", "search");
  const c = code.trim().slice(0, 80);
  const r = await resolveEmployeeCode(c, null);
  if (r && "error" in r) return { error: r.error };
  const emp = r ? await prisma.employee.findUnique({ where: { id: r.employeeId } }) : null;
  if (!emp) return { error: `No se encontró al empleado «${c.startsWith("SCA-") ? "gafete escaneado" : c}».` };
  if (emp.status !== "ACTIVE") return { error: `${emp.fullName} está dado de baja.` };
  return { label: `${emp.fullName} (${emp.employeeNumber})` };
}

export async function vehicleEntryAction(input: unknown): Promise<ActionResult<{ result: VehicleEntryResult }>> {
  try {
    const user = await requireWithQuota("vehicle.entry.create", "write");
    const parsed = vehicleEntrySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    return { ok: true, result: await registerVehicleEntry(user, parsed.data) };
  } catch (e) {
    return failure(e);
  }
}

export async function vehicleExitAction(input: unknown): Promise<ActionResult<{ message: string; warnings: string[] }>> {
  try {
    const user = await requireWithQuota("vehicle.entry.create", "write");
    const parsed = vehicleExitSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los datos.", fields: fieldErrors(parsed.error) };
    const r = await registerVehicleExit(user, parsed.data);
    return { ok: true, ...r };
  } catch (e) {
    return failure(e);
  }
}

export async function utilityDepartureAction(input: unknown): Promise<ActionResult<{ message: string; warnings: string[] }>> {
  try {
    const user = await requireWithQuota("vehicle.entry.create", "write");
    const parsed = utilityDepartureSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    const r = await registerUtilityDeparture(user, parsed.data);
    return { ok: true, message: r.message, warnings: r.warnings };
  } catch (e) {
    return failure(e);
  }
}

export async function utilityReturnAction(input: unknown): Promise<ActionResult<{ message: string; warnings: string[] }>> {
  try {
    const user = await requireWithQuota("vehicle.entry.create", "write");
    const parsed = utilityReturnSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    const r = await registerUtilityReturn(user, parsed.data);
    return { ok: true, ...r };
  } catch (e) {
    return failure(e);
  }
}

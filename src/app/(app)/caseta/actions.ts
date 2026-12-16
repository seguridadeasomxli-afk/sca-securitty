"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import {
  registerEmployeeEntry,
  registerEmployeeExit,
  registerExit,
  registerExternalEntry,
  resolveCheckpoint,
  screenPerson,
  type EntryResult,
} from "@/lib/access/service";
import { findKnownPerson, resolveScan, type KnownPerson, type ScanResult } from "@/lib/access/queries";
import { employeeEntrySchema, exitSchema, externalEntrySchema, fieldErrors } from "@/lib/access/schemas";
import { CHECKPOINT_COOKIE } from "./checkpoint";
import { failure, type ActionResult, requireWithQuota } from "./action-utils";

export type { ActionResult } from "./action-utils";

export async function selectCheckpointAction(checkpointId: string): Promise<ActionResult<object>> {
  try {
    const user = await requirePermission();
    await resolveCheckpoint(user, checkpointId);
    (await cookies()).set(CHECKPOINT_COOKIE, checkpointId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
    revalidatePath("/caseta");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

export async function resolveScanAction(checkpointId: string, raw: string): Promise<ActionResult<{ result: ScanResult }>> {
  try {
    const user = await requireWithQuota("inside.view", "search");
    const cp = await resolveCheckpoint(user, checkpointId);
    return { ok: true, result: await resolveScan(cp.siteId, raw.slice(0, 200)) };
  } catch (e) {
    return failure(e);
  }
}

export async function employeeEntryAction(input: unknown): Promise<ActionResult<{ result: EntryResult }>> {
  try {
    const user = await requireWithQuota("access.entry.create", "write");
    const parsed = employeeEntrySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los datos.", fields: fieldErrors(parsed.error) };
    const result = await registerEmployeeEntry(user, parsed.data);
    revalidatePath("/caseta");
    return { ok: true, result };
  } catch (e) {
    return failure(e);
  }
}

export async function employeeExitAction(checkpointId: string, code: string, clientId?: string): Promise<ActionResult<{ message: string; warnings: string[] }>> {
  try {
    const user = await requireWithQuota("access.exit.create", "write");
    const id = typeof clientId === "string" && /^[0-9a-f-]{36}$/i.test(clientId) ? clientId : undefined;
    const r = await registerEmployeeExit(user, checkpointId, code.slice(0, 80), { clientId: id });
    revalidatePath("/caseta");
    return { ok: true, message: r.message, warnings: r.warnings };
  } catch (e) {
    return failure(e);
  }
}

export interface PersonLookup {
  person: KnownPerson | null;
  warnings: string[];
  blocked: boolean;
}

/** Autocompletado por identificación + revisión previa contra lista restringida y documentos. */
export async function lookupPersonAction(args: {
  checkpointId: string;
  personType: "VISITOR" | "CONTRACTOR" | "SUPPLIER";
  idTypeId: string;
  idNumber: string;
  fullName?: string;
  companyId?: string | null;
}): Promise<ActionResult<PersonLookup>> {
  try {
    const user = await requireWithQuota("access.entry.create", "search");
    const cp = await resolveCheckpoint(user, args.checkpointId);
    const person = args.idTypeId && args.idNumber ? await findKnownPerson(args.idTypeId, args.idNumber.slice(0, 40)) : null;
    const s = await screenPerson({
      siteId: cp.siteId,
      personType: args.personType,
      personId: person?.personId,
      fullName: args.fullName || person?.fullName,
      idNumber: args.idNumber,
      companyId: args.companyId ?? person?.companyId,
    });
    const warnings = [
      ...s.restricted.map((m) => `${m.level === "BLOCK" ? "LISTA RESTRINGIDA · BLOQUEO TOTAL" : "Lista restringida · requiere supervisor"} (por ${m.matchedBy}): ${m.reason}`),
      ...s.expired.map((x) => `${x.label} vencido`),
      ...(s.companySuspended ? ["Empresa suspendida"] : []),
    ];
    return { ok: true, person, warnings, blocked: s.restricted.some((m) => m.level === "BLOCK") };
  } catch (e) {
    return failure(e);
  }
}

export async function externalEntryAction(input: unknown): Promise<ActionResult<{ result: EntryResult }>> {
  try {
    const user = await requireWithQuota("access.entry.create", "write");
    const parsed = externalEntrySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error) };
    const result = await registerExternalEntry(user, parsed.data);
    revalidatePath("/caseta");
    return { ok: true, result };
  } catch (e) {
    return failure(e);
  }
}

export async function exitAction(input: unknown): Promise<ActionResult<{ message: string; warnings: string[] }>> {
  try {
    const user = await requireWithQuota("access.exit.create", "write");
    const parsed = exitSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Revisa los datos.", fields: fieldErrors(parsed.error) };
    const r = await registerExit(user, parsed.data);
    // Sin revalidatePath: la página de salida se volvería a pintar como «cerrado» y se perdería la confirmación.
    // Las pantallas de caseta son dinámicas y se consultan frescas al navegar.
    return { ok: true, message: r.message, warnings: r.warnings };
  } catch (e) {
    return failure(e);
  }
}

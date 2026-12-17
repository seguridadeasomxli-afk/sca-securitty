"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ForbiddenError, getCurrentUser } from "@/lib/auth/session";
import { cancelVisit, createVisit, visitSchema, VisitError } from "@/lib/visits/service";
import { fieldErrors } from "@/lib/access/schemas";
import { currentRequestId, log } from "@/lib/log";
import { ModuleDisabledError } from "@/lib/modules/guards";

export interface VisitFormState {
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  attempt: number;
}

async function requireVisitPermission() {
  const user = await getCurrentUser();
  if (!user) throw new ForbiddenError("Tu sesión expiró.");
  if (!user.permissions.has("visit.preregister") && !user.permissions.has("visit.preregister.any")) throw new ForbiddenError();
  return user;
}

export async function createVisitAction(prev: VisitFormState, form: FormData): Promise<VisitFormState> {
  const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  let id: string;
  try {
    const user = await requireVisitPermission();
    const parsed = visitSchema.safeParse(values);
    if (!parsed.success) return { error: "Revisa los campos marcados.", fields: fieldErrors(parsed.error), values, attempt: prev.attempt + 1 };
    id = (await createVisit(user, parsed.data)).id;
  } catch (e) {
    if (e instanceof VisitError || e instanceof ForbiddenError || e instanceof ModuleDisabledError) return { error: e.message, values, attempt: prev.attempt + 1 };
    log.error("visits.unexpected", { requestId: await currentRequestId(), err: e });
    return { error: "No se pudo crear la cita.", values, attempt: prev.attempt + 1 };
  }
  revalidatePath("/visitas");
  redirect(`/visitas/${id}?nueva=1`);
}

export async function cancelVisitAction(visitId: string): Promise<{ error?: string }> {
  try {
    const user = await requireVisitPermission();
    await cancelVisit(user, visitId);
    revalidatePath("/visitas");
    revalidatePath(`/visitas/${visitId}`);
    return {};
  } catch (e) {
    if (e instanceof VisitError || e instanceof ForbiddenError) return { error: e.message };
    log.error("visits.unexpected", { requestId: await currentRequestId(), err: e });
    return { error: "No se pudo cancelar la cita." };
  }
}

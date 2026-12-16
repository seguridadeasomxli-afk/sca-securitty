"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { anonymizePerson, PrivacyError } from "@/lib/privacy/arco";
import { runRetention } from "@/lib/privacy/retention";

const BASE = "/admin/privacidad";

function back(params: Record<string, string>): never {
  redirect(`${BASE}?${new URLSearchParams(params).toString()}`);
}

export async function anonymizeAction(formData: FormData) {
  const user = await requirePermission("privacy.manage");
  await requireRecentAuth(user);
  const id = String(formData.get("id") ?? "");
  const q = String(formData.get("q") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 10) back({ q, error: "Indica el motivo o folio de la solicitud ARCO (mínimo 10 caracteres)." });
  if (formData.get("confirm") !== "on") back({ q, error: "Confirma que la anonimización es irreversible." });
  let msg: string;
  try {
    const r = await anonymizePerson(id, { userId: user.id, reason: reason.slice(0, 500) });
    msg = `Persona anonimizada: ${r.records} registro(s) y ${r.evidences} evidencia(s) eliminadas.`;
  } catch (e) {
    if (e instanceof PrivacyError) back({ q, error: e.message });
    throw e;
  }
  revalidatePath(BASE);
  back({ q, ok: msg });
}

export async function runRetentionAction() {
  await requireRecentAuth(await requirePermission("privacy.manage"));
  const r = await runRetention();
  revalidatePath(BASE);
  back({
    ok: `Retención aplicada: ${r.idPhotos} identificaciones y ${r.personPhotos} fotos purgadas; ${r.anonymizedRecords} registros y ${r.anonymizedPersons} personas anonimizadas.`,
  });
}

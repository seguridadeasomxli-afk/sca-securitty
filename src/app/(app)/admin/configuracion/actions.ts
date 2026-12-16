"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { prisma } from "@/lib/db";
import { getSettings, SETTINGS, type SettingKey } from "@/lib/settings";

export async function saveSettingsAction(formData: FormData) {
  const actor = await requirePermission("settings.manage");
  await requireRecentAuth(actor);
  const current = await getSettings();
  const errors: string[] = [];
  const updates: [SettingKey, unknown][] = [];
  for (const [key, def] of Object.entries(SETTINGS) as [SettingKey, (typeof SETTINGS)[SettingKey]][]) {
    const parsed = def.schema.safeParse(formData.get(key) ?? "");
    if (!parsed.success) errors.push(`${def.label}: ${parsed.error.issues[0]?.message}`);
    else if (parsed.data !== current[key]) updates.push([key, parsed.data]);
  }
  if (errors.length) redirect(`/admin/configuracion?error=${encodeURIComponent(errors.join(" · "))}`);
  await prisma.$transaction(async (tx) => {
    for (const [key, value] of updates) {
      await tx.systemSetting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
      await writeAudit({ userId: actor.id, action: "UPDATE", entityType: "SystemSetting", entityId: key, before: { value: current[key] }, after: { value } }, tx);
    }
  });
  revalidatePath("/admin/configuracion");
  redirect("/admin/configuracion?guardado=1");
}

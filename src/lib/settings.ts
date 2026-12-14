import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";

/** Ajustes globales con valor por defecto y validación. */
export const SETTINGS = {
  "retention.visitorIdPhotoDays": {
    label: "Purgar fotos de identificación de visitantes después de (días)",
    help: "LFPDPPP: minimiza la conservación de datos personales. 0 = no purgar.",
    schema: z.coerce.number().int().min(0).max(3650),
    default: 90,
  },
  "retention.visitorPhotoDays": {
    label: "Purgar fotografías de visitantes después de (días)",
    help: "Aplica a visitantes ocasionales; los recurrentes conservan su foto mientras estén vigentes.",
    schema: z.coerce.number().int().min(0).max(3650),
    default: 365,
  },
  "retention.accessRecordYears": {
    label: "Conservar registros de acceso (años)",
    help: "Después se anonimizan nombre e identificación; los conteos estadísticos se conservan.",
    schema: z.coerce.number().int().min(1).max(20),
    default: 5,
  },
  "alerts.emailRecipients": {
    label: "Correos para alertas críticas (separados por coma)",
    help: "Además de los supervisores del sitio.",
    schema: z
      .string()
      .trim()
      .max(1000)
      .refine((v) => v === "" || v.split(",").every((e) => z.string().email().safeParse(e.trim()).success), "Hay correos inválidos"),
    default: "",
  },
  "privacy.noticeVersion": {
    label: "Versión vigente del aviso de privacidad",
    help: "Se registra con cada aceptación en caseta.",
    schema: z.string().trim().min(1).max(30),
    default: "2026-01",
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]["default"];

export async function getSettings(): Promise<{ [K in SettingKey]: SettingValue<K> }> {
  const rows = await prisma.systemSetting.findMany({ where: { key: { in: Object.keys(SETTINGS) } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(SETTINGS)) {
    const parsed = def.schema.safeParse(map.get(key));
    out[key] = parsed.success ? parsed.data : def.default;
  }
  return out as { [K in SettingKey]: SettingValue<K> };
}

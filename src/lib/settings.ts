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
  "alerts.emailMinSeverity": {
    label: "Severidad mínima para avisar por correo",
    help: "CRITICAL, HIGH, MEDIUM o LOW. Las de menor severidad solo se avisan dentro del sistema.",
    schema: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
    default: "HIGH",
  },
  "alerts.visitorHostMinutes": {
    label: "Minutos para alertar visitante sin anfitrión confirmado",
    help: "Si el anfitrión no confirma la llegada en este tiempo se genera alerta media.",
    schema: z.coerce.number().int().min(5).max(480),
    default: 30,
  },
  "dockCalls.notifyMinutes": {
    label: "Minutos para alertar una llamada a andén sin aviso al operador",
    help: "Patio pensión (D-064): si la caseta del patio pensión no marca «Avisé al operador» en este tiempo, se genera alerta.",
    schema: z.coerce.number().int().min(2).max(240),
    default: 10,
  },
  "dockCalls.entryMinutes": {
    label: "Minutos para alertar una unidad llamada que no entra por la caseta de carga",
    help: "Se cuenta desde la llamada de Embarques hasta la entrada registrada en la caseta de carga.",
    schema: z.coerce.number().int().min(5).max(480),
    default: 30,
  },
  "config.dualApproval": {
    label: "Doble aprobación para desactivar módulos (si / no)",
    help: "Con «si», desactivar un módulo o acción queda pendiente hasta que otra persona con permiso de aprobar lo autorice.",
    schema: z.enum(["no", "si"]),
    default: "no",
  },
  "privacy.noticeVersion": {
    label: "Versión vigente del aviso de privacidad",
    help: "Se registra con cada aceptación en caseta.",
    schema: z.string().trim().min(1).max(30),
    default: "2026-01",
  },
  "privacy.noticeText": {
    label: "Aviso de privacidad y reglamento (texto corto en caseta)",
    help: "Se muestra a la persona antes de firmar en caseta.",
    schema: z.string().trim().min(20).max(4000),
    default:
      "Sus datos personales (nombre, identificación, fotografía y firma) se recaban para controlar el acceso y la seguridad de las instalaciones, conforme a la Ley Federal de Protección de Datos Personales en Posesión de los Particulares. Se conservan por el plazo definido en la política de retención y no se comparten con terceros salvo requerimiento de autoridad. Puede ejercer sus derechos ARCO con el área de Seguridad Patrimonial. Al ingresar se compromete a portar el gafete visible, permanecer en las zonas autorizadas, seguir las indicaciones de seguridad y devolver el gafete a la salida.",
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

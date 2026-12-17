import { z } from "zod";

/** Esquemas compartidos cliente/servidor para la operación de caseta. */

const id = z.string().trim().min(1).max(40);
const dataUrl = (label: string) =>
  z
    .string({ error: `Falta ${label}.` })
    .min(32, `Falta ${label}.`)
    .max(12_000_000, `${label} es demasiado grande.`)
    .regex(/^data:image\/(jpeg|png|webp);base64,/, `${label} no es una imagen válida.`);

export const supervisorSchema = z.object({
  username: z.string().trim().min(1, "Usuario del supervisor requerido.").max(120),
  password: z.string().min(1, "Contraseña del supervisor requerida.").max(200),
  totp: z.string().trim().max(10).optional().or(z.literal("")),
  justification: z.string().trim().min(10, "La justificación debe tener al menos 10 caracteres.").max(1000),
});
export type SupervisorInput = z.infer<typeof supervisorSchema>;

export const employeeEntrySchema = z.object({
  clientId: z.string().uuid(),
  checkpointId: id,
  code: z.string().trim().min(1, "Escanea el gafete o escribe el número de empleado.").max(80),
});
export type EmployeeEntryInput = z.infer<typeof employeeEntrySchema>;

/** Valores de campos personalizados: claves acotadas, valores primitivos cortos. */
export const customFieldsInput = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
  .refine((o) => Object.keys(o).length <= 40, "Demasiados campos personalizados.")
  .optional()
  .default({});

export const EXTERNAL_TYPES = ["VISITOR", "CONTRACTOR", "SUPPLIER"] as const;

export const externalEntrySchema = z
  .object({
    clientId: z.string().uuid(),
    checkpointId: id,
    personType: z.enum(EXTERNAL_TYPES),
    visitId: id.optional().nullable(),
    personId: id.optional().nullable(),
    fullName: z.string().trim().min(5, "Nombre completo requerido.").max(150),
    idTypeId: id,
    idNumber: z.string().trim().min(3, "Número de identificación requerido.").max(40),
    companyId: id.optional().nullable(),
    companyName: z.string().trim().max(200).optional().nullable(),
    hostEmployeeId: z.string({ error: "Selecciona a quién visita." }).trim().min(1, "Selecciona a quién visita.").max(40),
    reasonId: id.optional().nullable(),
    reasonText: z.string().trim().max(300).optional().nullable(),
    authorizedBy: z.string().trim().min(3, "Indica quién autoriza o solicita el ingreso.").max(150),
    /** Obligatorio mientras el módulo de gafetes esté activo en la caseta (lo valida el servicio). */
    badgeId: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
    items: z
      .array(z.object({ description: z.string().trim().min(2).max(150), serialNumber: z.string().trim().max(80).optional().nullable() }))
      .max(20)
      .default([]),
    notes: z.string().trim().max(1000).optional().nullable(),
    personPhoto: dataUrl("la foto de la persona"),
    idPhoto: dataUrl("la foto de la identificación"),
    signature: dataUrl("la firma"),
    privacyAccepted: z.literal(true, { error: "La persona debe aceptar el reglamento y el aviso de privacidad." }),
    alertId: id.optional().nullable(),
    supervisor: supervisorSchema.optional().nullable(),
    /** Campos personalizados (C7): los valida el servicio contra la configuración de la caseta. */
    customFields: customFieldsInput,
  })
  .superRefine((v, ctx) => {
    if (!v.companyId && !v.companyName?.trim()) {
      ctx.addIssue({ code: "custom", path: ["companyName"], message: "Indica la empresa de procedencia." });
    }
    if (!v.reasonId && !v.reasonText?.trim()) {
      ctx.addIssue({ code: "custom", path: ["reasonId"], message: "Indica el asunto o motivo." });
    }
  });
type ExternalEntryParsed = z.infer<typeof externalEntrySchema>;
export type ExternalEntryInput = Omit<ExternalEntryParsed, "customFields"> & { customFields?: ExternalEntryParsed["customFields"] };

export const exitSchema = z.object({
  /** UUID del dispositivo (idempotencia de la cola sin conexión) */
  clientId: z.string().uuid().optional(),
  checkpointId: id,
  recordId: id,
  badgeReturned: z.boolean().nullable(),
  verifiedItemIds: z.array(id).max(50).default([]),
  exitNotes: z.string().trim().max(1000).optional().nullable(),
});
export type ExitInput = z.infer<typeof exitSchema>;

/** Primer mensaje por campo, para mostrar errores junto a cada control. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    out[key] ??= issue.message;
  }
  return out;
}

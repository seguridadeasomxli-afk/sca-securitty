import { z } from "zod";

/** Correo por renglón o separados por coma / punto y coma; sin duplicados. */
export function parseRecipients(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

export const MAX_RECIPIENTS = 20;

export const scheduledReportSchema = z.object({
  name: z.string().trim().min(3, "Escribe un nombre de al menos 3 caracteres").max(120),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"], { message: "Elige la frecuencia" }),
  format: z.enum(["xlsx", "pdf"], { message: "Elige el formato" }),
  hour: z.coerce.number().int().min(0, "Hora de 0 a 23").max(23, "Hora de 0 a 23"),
  recipients: z
    .string()
    .transform(parseRecipients)
    .pipe(
      z
        .array(z.string().email("Correo no válido"))
        .min(1, "Agrega al menos un destinatario")
        .max(MAX_RECIPIENTS, `Máximo ${MAX_RECIPIENTS} destinatarios`),
    ),
});

export type ScheduledReportInput = z.infer<typeof scheduledReportSchema>;

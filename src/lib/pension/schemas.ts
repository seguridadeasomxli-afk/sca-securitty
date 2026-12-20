import { z } from "zod";
import { supervisorSchema } from "@/lib/access/schemas";
import { LICENSE_TYPES, TRAILER_TYPES, sealListSchema } from "@/lib/cargo/schemas";
import { imageDataUrl, plateSchema } from "@/lib/vehicles/schemas";

/** Esquemas compartidos cliente/servidor: patio pensión (docs/PATIO_PENSION.md). */

const id = z.string().trim().min(1).max(40);
const upper = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .pipe(z.string().max(max));
const code = (label: string) =>
  z
    .string({ error: `${label} requerido.` })
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().min(2, `${label} requerido.`).max(30, `${label} demasiado largo.`));

export const PENSION_KINDS = ["UNIT_WITH_DRIVER", "TRAILER_ONLY"] as const;

export const pensionArrivalSchema = z
  .object({
    clientId: z.string().uuid(),
    checkpointId: id,
    kind: z.enum(PENSION_KINDS, { error: "Indica si llega unidad con operador o remolque solo." }),
    driver: z
      .object({
        personId: id.optional().nullable(),
        fullName: z.string().trim().min(5, "Nombre del operador requerido.").max(150),
        licenseNumber: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
          .pipe(z.string().min(5, "Número de licencia federal requerido.").max(30)),
        licenseType: z.enum(LICENSE_TYPES, { error: "Tipo de licencia requerido." }),
        licenseExpiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Vigencia de la licencia requerida."),
        photo: imageDataUrl("la foto del operador"),
      })
      .optional()
      .nullable(),
    carrierCompanyId: id.optional().nullable(),
    carrierName: z.string().trim().max(200).optional().nullable(),
    tractorPlate: plateSchema.optional().nullable(),
    tractorEconomic: code("Económico del tracto").optional().nullable(),
    hasTrailer: z.boolean(),
    trailer: z
      .object({
        economic: code("Económico del remolque"),
        plate: upper(12).optional().nullable(),
        type: z.enum(TRAILER_TYPES, { error: "Tipo de remolque requerido." }),
        containerNumber: upper(15).optional().nullable(),
      })
      .optional()
      .nullable(),
    movementTypeId: z.string({ error: "Tipo de movimiento requerido." }).trim().min(1, "Tipo de movimiento requerido.").max(40),
    operationTypeId: z.string({ error: "Tipo de operación requerido." }).trim().min(1, "Tipo de operación requerido.").max(40),
    shipmentCode: z.string().trim().toUpperCase().max(40).optional().nullable(),
    customerRef: z.string().trim().max(60).optional().nullable(),
    loaded: z.boolean({ error: "Indica si viene cargada o vacía." }),
    seals: sealListSchema,
    location: z.string().trim().max(40).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    alertId: id.optional().nullable(),
    supervisor: supervisorSchema.optional().nullable(),
  })
  .superRefine((v, ctx) => {
    const withDriver = v.kind === "UNIT_WITH_DRIVER";
    if (withDriver && !v.driver) ctx.addIssue({ code: "custom", path: ["driver.fullName"], message: "Datos del operador requeridos." });
    if (withDriver && !v.tractorPlate) ctx.addIssue({ code: "custom", path: ["tractorPlate"], message: "Placas del tracto requeridas." });
    if (withDriver && !v.tractorEconomic) ctx.addIssue({ code: "custom", path: ["tractorEconomic"], message: "Económico del tracto requerido." });
    if (!withDriver && (v.driver || v.tractorPlate)) ctx.addIssue({ code: "custom", path: ["kind"], message: "Un remolque solo no lleva operador ni tracto." });
    if (!withDriver && !v.hasTrailer) ctx.addIssue({ code: "custom", path: ["hasTrailer"], message: "Un remolque solo requiere los datos del remolque." });
    if (!v.carrierCompanyId && !v.carrierName?.trim()) ctx.addIssue({ code: "custom", path: ["carrierName"], message: "Indica la empresa transportista." });
    if (v.hasTrailer && !v.trailer) ctx.addIssue({ code: "custom", path: ["trailer.economic"], message: "Datos del remolque requeridos." });
    if (v.hasTrailer && v.trailer?.type.startsWith("CONTAINER") && !v.trailer.containerNumber) {
      ctx.addIssue({ code: "custom", path: ["trailer.containerNumber"], message: "Número de contenedor requerido." });
    }
    if (!v.hasTrailer && v.loaded) ctx.addIssue({ code: "custom", path: ["loaded"], message: "Sin remolque la unidad está vacía." });
    if (!v.hasTrailer && v.seals.length) ctx.addIssue({ code: "custom", path: ["seals"], message: "Sin remolque no se registran sellos." });
    // CTPAT: los sellos de pensión son obligatorios en una unidad cargada (acción pension.seals)
    if (v.loaded && v.seals.length === 0) ctx.addIssue({ code: "custom", path: ["seals"], message: "Una unidad cargada debe traer al menos un sello." });
    if (v.driver && Number.isNaN(new Date(`${v.driver.licenseExpiresAt}T12:00:00Z`).getTime())) {
      ctx.addIssue({ code: "custom", path: ["driver.licenseExpiresAt"], message: "Fecha inválida." });
    }
  });
export type PensionArrivalInput = z.infer<typeof pensionArrivalSchema>;

/** Salida del patio pensión sin llamada a andén (la unidad se retira sin entrar a la planta). */
export const pensionLeaveSchema = z.object({
  checkpointId: id,
  pensionStayId: id,
  reason: z.string().trim().min(5, "Indica el motivo de la salida.").max(500),
});
export type PensionLeaveInput = z.infer<typeof pensionLeaveSchema>;

// --- Llamadas a andén (Embarques) ----------------------------------------------------------------

export const DOCK_CALL_PRIORITIES = ["NORMAL", "URGENT"] as const;

export const dockCallRequestSchema = z.object({
  pensionStayId: id,
  dockId: z.string({ error: "Elige el andén." }).trim().min(1, "Elige el andén.").max(40),
  priority: z.enum(DOCK_CALL_PRIORITIES).default("NORMAL"),
  note: z.string().trim().max(300, "Nota demasiado larga.").optional().nullable(),
  /** El andén está ocupado o ya tiene una llamada y Embarques confirmó que aun así la quiere. */
  confirmBusy: z.boolean().default(false),
});
export type DockCallRequestInput = z.infer<typeof dockCallRequestSchema>;

export const dockCallChangeSchema = z.object({
  dockCallId: id,
  dockId: z.string({ error: "Elige el andén." }).trim().min(1, "Elige el andén.").max(40),
  priority: z.enum(DOCK_CALL_PRIORITIES),
  note: z.string().trim().max(300, "Nota demasiado larga.").optional().nullable(),
  confirmBusy: z.boolean().default(false),
});
export type DockCallChangeInput = z.infer<typeof dockCallChangeSchema>;

export const dockCallCancelSchema = z.object({
  dockCallId: id,
  reason: z.string().trim().min(5, "Indica el motivo de la cancelación.").max(300),
});
export type DockCallCancelInput = z.infer<typeof dockCallCancelSchema>;

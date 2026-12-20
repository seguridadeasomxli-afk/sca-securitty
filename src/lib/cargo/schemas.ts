import { z } from "zod";
import { customFieldsInput, supervisorSchema } from "@/lib/access/schemas";
import { imageDataUrl, plateSchema } from "@/lib/vehicles/schemas";
import { INSPECTION_POINT_COUNT, MAX_SEALS, duplicateSeals } from "@/lib/vehicles/rules";

/** Esquemas compartidos cliente/servidor: transporte de carga. */

const id = z.string().trim().min(1).max(40);
const code = (label: string, min = 2) =>
  z
    .string({ error: `${label} requerido.` })
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().min(min, `${label} requerido.`).max(30, `${label} demasiado largo.`));

export const SEAL_TYPES = ["BOLT", "CABLE", "PLASTIC", "ELECTRONIC", "OTHER"] as const;
export const TRAILER_TYPES = ["DRY_VAN", "REEFER", "FLATBED", "CONTAINER_20", "CONTAINER_40", "CONTAINER_53"] as const;
export const LICENSE_TYPES = ["A", "B", "C", "D", "E", "F"] as const;

export const sealSchema = z.object({
  number: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .pipe(z.string().min(4, "Número de sello inválido.").max(30)),
  type: z.enum(SEAL_TYPES, { error: "Tipo de sello requerido." }),
  position: z.string().trim().max(60).optional().nullable(),
  photo: imageDataUrl("la foto del sello"),
});
export type SealInput = z.infer<typeof sealSchema>;

export const sealListSchema = z
  .array(sealSchema)
  .max(MAX_SEALS, `Máximo ${MAX_SEALS} sellos.`)
  .default([])
  .superRefine((seals, ctx) => {
    const dup = duplicateSeals(seals.map((s) => s.number));
    if (dup.length) ctx.addIssue({ code: "custom", message: `Sello repetido: ${dup.join(", ")}.` });
  });

export const inspectionSchema = z.object({
  items: z
    .array(
      z.object({
        point: z.number().int().min(1).max(INSPECTION_POINT_COUNT),
        ok: z.boolean(),
        notes: z.string().trim().max(500).optional().nullable(),
        photo: imageDataUrl("la foto del punto").optional().nullable(),
      }),
    )
    .length(INSPECTION_POINT_COUNT, `Revisa los ${INSPECTION_POINT_COUNT} puntos de inspección.`)
    .superRefine((items, ctx) => {
      if (new Set(items.map((i) => i.point)).size !== INSPECTION_POINT_COUNT) {
        ctx.addIssue({ code: "custom", message: "Puntos de inspección repetidos." });
      }
      items.forEach((it, i) => {
        if (!it.ok && (it.notes?.trim().length ?? 0) < 5) {
          ctx.addIssue({ code: "custom", path: [i, "notes"], message: `Describe el hallazgo del punto ${it.point}.` });
        }
        if (!it.ok && !it.photo) {
          ctx.addIssue({ code: "custom", path: [i, "photo"], message: `Toma foto del hallazgo del punto ${it.point}.` });
        }
      });
    }),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type InspectionInput = z.infer<typeof inspectionSchema>;

export const companionSchema = z.object({
  fullName: z.string().trim().min(5, "Nombre del acompañante requerido.").max(150),
  idTypeId: id,
  idNumber: z.string().trim().min(3, "Identificación del acompañante requerida.").max(40),
});

export const cargoEntrySchema = z
  .object({
    clientId: z.string().uuid(),
    checkpointId: id,
    driver: z.object({
      personId: id.optional().nullable(),
      fullName: z.string().trim().min(5, "Nombre del chofer requerido.").max(150),
      licenseNumber: z
        .string()
        .trim()
        .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
        .pipe(z.string().min(5, "Número de licencia federal requerido.").max(30)),
      licenseType: z.enum(LICENSE_TYPES, { error: "Tipo de licencia requerido." }),
      licenseExpiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Vigencia de la licencia requerida."),
      photo: imageDataUrl("la foto del chofer"),
    }),
    carrierCompanyId: id.optional().nullable(),
    carrierName: z.string().trim().max(200).optional().nullable(),
    tractorPlate: plateSchema,
    tractorPlateState: z.string().trim().max(60).optional().nullable(),
    tractorEconomic: code("Económico del tracto"),
    hasTrailer: z.boolean(),
    trailer: z
      .object({
        economic: code("Económico del remolque"),
        plate: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
          .pipe(z.string().max(12))
          .optional()
          .nullable(),
        type: z.enum(TRAILER_TYPES, { error: "Tipo de remolque requerido." }),
        containerNumber: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
          .pipe(z.string().max(15))
          .optional()
          .nullable(),
      })
      .optional()
      .nullable(),
    movementTypeId: z.string().trim().max(40).optional().nullable(),
    movementCode: z.enum(["LOAD", "UNLOAD", "EMPTY", "TRAILER_SWAP", "YARD_MOVE"], { error: "Tipo de movimiento requerido." }),
    operationTypeId: z.string({ error: "Tipo de operación requerido." }).trim().min(1, "Tipo de operación requerido.").max(40),
    shipmentCode: z.string().trim().toUpperCase().max(40).optional().nullable(),
    customerRef: z.string().trim().max(60).optional().nullable(),
    bolNumber: z.string().trim().max(60).optional().nullable(),
    loadedOnEntry: z.boolean(),
    seals: sealListSchema,
    inspection: inspectionSchema,
    dockId: id.optional().nullable(),
    /** Llamada a andén desde el patio pensión que atiende esta entrada (D-064). */
    dockCallId: id.optional().nullable(),
    companions: z.array(companionSchema).max(3, "Máximo 3 acompañantes.").default([]),
    notes: z.string().trim().max(1000).optional().nullable(),
    alertId: id.optional().nullable(),
    supervisor: supervisorSchema.optional().nullable(),
    customFields: customFieldsInput,
  })
  .superRefine((v, ctx) => {
    if (!v.carrierCompanyId && !v.carrierName?.trim()) {
      ctx.addIssue({ code: "custom", path: ["carrierName"], message: "Indica la empresa transportista." });
    }
    if (v.hasTrailer && !v.trailer) ctx.addIssue({ code: "custom", path: ["trailer.economic"], message: "Datos del remolque requeridos." });
    if (v.hasTrailer && v.trailer?.type.startsWith("CONTAINER") && !v.trailer.containerNumber) {
      ctx.addIssue({ code: "custom", path: ["trailer.containerNumber"], message: "Número de contenedor requerido." });
    }
    if (v.movementCode === "UNLOAD" && !v.hasTrailer) ctx.addIssue({ code: "custom", path: ["hasTrailer"], message: "Una descarga requiere remolque." });
    if ((v.movementCode === "LOAD" || v.movementCode === "UNLOAD") && !v.shipmentCode?.trim()) {
      ctx.addIssue({ code: "custom", path: ["shipmentCode"], message: "ID de embarque requerido para carga y descarga." });
    }
    if (!v.hasTrailer && v.loadedOnEntry) ctx.addIssue({ code: "custom", path: ["loadedOnEntry"], message: "Sin remolque la unidad entra vacía." });
    if (v.hasTrailer && v.loadedOnEntry && v.seals.length === 0) {
      ctx.addIssue({ code: "custom", path: ["seals"], message: "Una unidad cargada debe traer al menos un sello." });
    }
    const exp = new Date(`${v.driver.licenseExpiresAt}T12:00:00Z`);
    if (Number.isNaN(exp.getTime())) ctx.addIssue({ code: "custom", path: ["driver.licenseExpiresAt"], message: "Fecha inválida." });
  });
type CargoEntryParsed = z.infer<typeof cargoEntrySchema>;
export type CargoEntryInput = Omit<CargoEntryParsed, "customFields"> & { customFields?: CargoEntryParsed["customFields"] };

export const dockActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), checkpointId: id, cargoAccessId: id, dockId: id }),
  z.object({ action: z.literal("arrive"), checkpointId: id, cargoAccessId: id }),
  z.object({ action: z.literal("release"), checkpointId: id, cargoAccessId: id, loadingSeals: sealListSchema }),
]);
export type DockActionInput = z.infer<typeof dockActionSchema>;

export const cargoExitSchema = z
  .object({
    checkpointId: id,
    cargoAccessId: id,
    /** same = sale con el mismo remolque; none = lo deja en patio y sale sin remolque; yard = engancha uno del patio. */
    trailerMode: z.enum(["same", "none", "yard"]),
    yardStayId: id.optional().nullable(),
    /** Ubicación en patio del remolque que se deja (cajón). */
    dropLocation: z.string().trim().max(40).optional().nullable(),
    droppedLoaded: z.boolean().optional().nullable(),
    loadedOnExit: z.boolean(),
    seals: sealListSchema,
    inspection: inspectionSchema.optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    supervisor: supervisorSchema.optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.trailerMode === "yard" && !v.yardStayId) ctx.addIssue({ code: "custom", path: ["yardStayId"], message: "Selecciona el remolque del patio." });
    if (v.trailerMode === "none" && v.loadedOnExit) ctx.addIssue({ code: "custom", path: ["loadedOnExit"], message: "Sin remolque la unidad sale vacía." });
    if (v.trailerMode === "none" && v.seals.length) ctx.addIssue({ code: "custom", path: ["seals"], message: "Sin remolque no se registran sellos de salida." });
    if (v.loadedOnExit && v.seals.length === 0) ctx.addIssue({ code: "custom", path: ["seals"], message: "Una unidad cargada debe salir con al menos un sello." });
    if (v.loadedOnExit && !v.inspection) ctx.addIssue({ code: "custom", path: ["inspection"], message: "Una unidad cargada requiere inspección de 17 puntos a la salida." });
  });
export type CargoExitInput = z.infer<typeof cargoExitSchema>;

export const yardLocationSchema = z.object({
  yardStayId: id,
  location: z.string().trim().min(1, "Ubicación requerida.").max(40),
});

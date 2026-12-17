import { z } from "zod";
import { customFieldsInput, supervisorSchema } from "@/lib/access/schemas";
import { VEHICLE_CHECK } from "@/lib/labels";

/** Esquemas compartidos cliente/servidor: vehículos ligeros y utilitarios. */

const id = z.string().trim().min(1).max(40);

export const imageDataUrl = (label: string) =>
  z
    .string({ error: `Falta ${label}.` })
    .min(32, `Falta ${label}.`)
    .max(12_000_000, `${label} es demasiado grande.`)
    .regex(/^data:image\/(jpeg|png|webp);base64,/, `${label} no es una imagen válida.`);

export const plateSchema = z
  .string({ error: "Placas requeridas." })
  .trim()
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
  .pipe(z.string().min(4, "Placas inválidas (mínimo 4 caracteres).").max(12, "Placas inválidas."));

export const LIGHT_CATEGORIES = ["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR"] as const;
export const UTILITY_CATEGORIES = ["COMPANY_UTILITY", "COMPANY_PICKUP"] as const;

/** Conductor u ocupante: un empleado (por gafete o número; se registra su entrada) o una persona ya dentro. */
export const personPickSchema = z.object({
  kind: z.enum(["employee", "record"]),
  value: z.string().trim().min(1).max(80),
  label: z.string().max(200).optional(),
});
export type PersonPick = z.infer<typeof personPickSchema>;

const checkKeys = Object.keys(VEHICLE_CHECK) as [string, ...string[]];
export const checklistSchema = z.partialRecord(z.enum(checkKeys), z.boolean()).default({});

export const vehicleEntrySchema = z
  .object({
    clientId: z.string().uuid(),
    checkpointId: id,
    category: z.enum(LIGHT_CATEGORIES, { error: "Selecciona la categoría." }),
    plate: plateSchema,
    plateState: z.string().trim().max(60).optional().nullable(),
    make: z.string().trim().min(2, "Marca requerida.").max(60),
    model: z.string().trim().max(60).optional().nullable(),
    color: z.string().trim().min(3, "Color requerido.").max(40),
    vehicleType: z.string().trim().max(40).optional().nullable(),
    driver: personPickSchema.nullable().refine((v) => v !== null, "Indica quién conduce."),
    occupants: z.array(personPickSchema).max(8, "Máximo 8 acompañantes.").default([]),
    checklist: checklistSchema,
    photos: z.array(imageDataUrl("la foto del vehículo")).max(3).default([]),
    parkingSpot: z.string().trim().max(30).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    alertId: id.optional().nullable(),
    supervisor: supervisorSchema.optional().nullable(),
    customFields: customFieldsInput,
  })
  .superRefine((v, ctx) => {
    // Visitantes, proveedores y contratistas: al menos una foto del vehículo.
    if (v.category !== "EMPLOYEE" && v.photos.length === 0) {
      ctx.addIssue({ code: "custom", path: ["photos"], message: "Toma al menos una foto del vehículo." });
    }
    const keys = [v.driver, ...v.occupants].filter(Boolean).map((p) => `${p!.kind}:${p!.value.toUpperCase()}`);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", path: ["occupants"], message: "Una persona aparece dos veces." });
    }
  });
type VehicleEntryParsed = z.infer<typeof vehicleEntrySchema>;
export type VehicleEntryInput = Omit<VehicleEntryParsed, "customFields"> & { customFields?: VehicleEntryParsed["customFields"] };

export const vehicleExitSchema = z.object({
  checkpointId: id,
  vehicleAccessId: id,
  /** Registros de personas (sin gafete ni pertenencias) que salen junto con el vehículo. */
  closeRecordIds: z.array(id).max(10).default([]),
  checklist: checklistSchema,
  exitNotes: z.string().trim().max(1000).optional().nullable(),
});
export type VehicleExitInput = z.infer<typeof vehicleExitSchema>;

const fuel = z.coerce
  .number({ error: "Indica el combustible." })
  .int()
  .min(0)
  .max(100);
const odometer = z.coerce
  .number({ error: "Kilometraje requerido." })
  .int("Kilometraje sin decimales.")
  .min(0, "Kilometraje inválido.")
  .max(2_000_000, "Kilometraje inválido.");

export const utilityDepartureSchema = z.object({
  clientId: z.string().uuid(),
  checkpointId: id,
  vehicleId: z.string({ error: "Selecciona el utilitario." }).trim().min(1, "Selecciona el utilitario.").max(40),
  responsibleCode: z.string({ error: "Indica el responsable." }).trim().min(1, "Indica el responsable (gafete o número).").max(80),
  destination: z.string().trim().min(3, "Destino requerido.").max(200),
  authorizedBy: z.string().trim().min(3, "Indica quién autoriza la salida.").max(150),
  /** Hora estimada de regreso "HH:MM" en la zona del sitio (si ya pasó hoy, es mañana). */
  expectedReturn: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora estimada de regreso requerida."),
  odometerOut: odometer,
  fuelOut: fuel,
  checklist: checklistSchema,
  photos: z.array(imageDataUrl("la foto del vehículo")).max(3).default([]),
  notes: z.string().trim().max(1000).optional().nullable(),
  customFields: customFieldsInput,
});
type UtilityDepartureParsed = z.infer<typeof utilityDepartureSchema>;
export type UtilityDepartureInput = Omit<UtilityDepartureParsed, "customFields"> & { customFields?: UtilityDepartureParsed["customFields"] };

export const utilityReturnSchema = z.object({
  checkpointId: id,
  tripId: id,
  odometerIn: odometer,
  fuelIn: fuel,
  checklist: checklistSchema,
  photos: z.array(imageDataUrl("la foto del vehículo")).max(3).default([]),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type UtilityReturnInput = z.infer<typeof utilityReturnSchema>;

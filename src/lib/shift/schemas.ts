import { z } from "zod";
import { imageDataUrl } from "@/lib/vehicles/schemas";

const id = z.string().trim().min(1).max(40);

export const shiftLogSchema = z.object({
  checkpointId: id,
  text: z.string().trim().min(3, "Describe la novedad (mínimo 3 caracteres).").max(4000, "Máximo 4000 caracteres."),
  photos: z.array(imageDataUrl("la foto")).max(3, "Máximo 3 fotos.").default([]),
});

export const handoverSchema = z.object({
  checkpointId: id,
  notes: z.string().trim().max(4000).optional(),
  outgoingSignature: imageDataUrl("tu firma"),
  incoming: z.object({
    username: z.string().trim().min(1, "Usuario de quien recibe requerido.").max(120),
    password: z.string().min(1, "Contraseña requerida.").max(200),
    totp: z.string().trim().max(10).optional(),
  }),
  incomingSignature: imageDataUrl("la firma de quien recibe"),
});

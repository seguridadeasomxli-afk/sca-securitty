import { z } from "zod";
import { passwordMessage } from "./password";

const ids = z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().min(1).max(64)));

export const userInputSchema = z
  .object({
    name: z.string().trim().min(3, "Nombre demasiado corto").max(120),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{3,40}$/, "Solo minúsculas, números, punto, guion y guion bajo (3 a 40)"),
    email: z.string().trim().toLowerCase().email("Correo inválido"),
    roleId: z.string().min(1, "Selecciona un rol"),
    employeeId: z.preprocess((v) => (v === "" ? undefined : v), z.string().optional()),
    active: z.preprocess((v) => v === "on" || v === true, z.boolean()),
    password: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(512).optional()),
    siteIds: ids,
    checkpointIds: ids,
  })
  .superRefine((v, ctx) => {
    if (v.password) {
      const msg = passwordMessage(v.password, { username: v.username, email: v.email, name: v.name });
      if (msg) ctx.addIssue({ code: "custom", path: ["password"], message: msg });
    }
  });

export type UserInput = z.infer<typeof userInputSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Ingresa tu contraseña actual"),
    newPassword: z.string().max(512),
    confirmPassword: z.string(),
  })
  .superRefine((v, ctx) => {
    const msg = passwordMessage(v.newPassword);
    if (msg) ctx.addIssue({ code: "custom", path: ["newPassword"], message: msg });
    if (v.newPassword !== v.confirmPassword)
      ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "Las contraseñas no coinciden" });
    if (v.newPassword === v.currentPassword)
      ctx.addIssue({ code: "custom", path: ["newPassword"], message: "Debe ser distinta de la actual" });
  });

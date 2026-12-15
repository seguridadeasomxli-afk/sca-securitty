import { createHmac } from "node:crypto";
import { deriveKey } from "../keys";
import { hashPassword, verifyPassword } from "./password";

/** PIN de caseta (D-S01): 6 dígitos, válido solo desde una tableta registrada. */
export const PIN_MAX_FAILURES = 5;

function pinMaterial(userId: string, pin: string): string {
  return createHmac("sha256", deriveKey("device-pin/v1")).update(`${userId}:${pin}`).digest("base64url");
}

/** null si el PIN es aceptable; si no, el motivo. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return "El PIN debe tener exactamente 6 dígitos.";
  if (/^(\d)\1{5}$/.test(pin)) return "El PIN no puede repetir el mismo dígito.";
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]!);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return "El PIN no puede ser una secuencia (123456, 654321…).";
  if (/^(\d\d)\1\1$|^(\d\d\d)\2$/.test(pin)) return "El PIN no puede repetir un patrón (121212, 123123…).";
  if (["000000", "123123", "112233", "102030", "147258", "159753", "123321", "789456", "696969", "101010"].includes(pin)) return "Ese PIN es demasiado común.";
  return null;
}

export async function hashPin(userId: string, pin: string): Promise<string> {
  return hashPassword(pinMaterial(userId, pin));
}

export async function verifyPin(userId: string, pinHash: string, pin: string): Promise<boolean> {
  return /^\d{6}$/.test(pin) && verifyPassword(pinHash, pinMaterial(userId, pin));
}


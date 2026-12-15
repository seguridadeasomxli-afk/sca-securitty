import { createHmac, timingSafeEqual } from "node:crypto";
import { deriveKey } from "./keys";

/** Token de las tareas internas: HMAC con una llave propia (SEC-025); nunca sale del servidor. */
export async function taskToken(): Promise<string> {
  return createHmac("sha256", deriveKey("task-token/v1")).update("sca-tareas").digest("hex");
}

export async function isValidTaskToken(value: string | null): Promise<boolean> {
  if (!value || !process.env.AUTH_SECRET) return false;
  const expected = Buffer.from(await taskToken());
  const got = Buffer.from(value);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

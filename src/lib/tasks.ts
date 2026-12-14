/**
 * Token de las tareas internas, derivado de AUTH_SECRET (nunca sale del servidor).
 * Usa Web Crypto para poder cargarse también desde `instrumentation`.
 */
export async function taskToken(): Promise<string> {
  const data = new TextEncoder().encode(`${process.env.AUTH_SECRET ?? ""}:sca-tareas`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function isValidTaskToken(value: string | null): Promise<boolean> {
  if (!value || !process.env.AUTH_SECRET) return false;
  const expected = await taskToken();
  if (value.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < value.length; i++) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

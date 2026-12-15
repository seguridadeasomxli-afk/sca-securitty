/**
 * Enmascarado de datos personales para listas y pantallas que no requieren el valor completo
 * (SEC-013). Puro: se puede usar en componentes de servidor y cliente.
 */
/** Enmascara dejando visibles los últimos `visible` caracteres: `••••••1234`. */
export function maskTail(value: string | null | undefined, visible = 4): string {
  if (!value) return "";
  if (value.startsWith("ANON-")) return "anonimizado";
  const v = value.trim();
  if (v.length <= visible) return "•".repeat(v.length);
  return "•".repeat(Math.min(v.length - visible, 8)) + v.slice(-visible);
}

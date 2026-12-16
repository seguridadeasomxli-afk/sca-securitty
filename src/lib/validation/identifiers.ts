/** Validadores de identificadores usados en México y en logística. */

/** RFC persona moral (12) o física (13). No valida homoclave contra SAT. */
export const RFC_REGEX = /^([A-ZÑ&]{3,4})(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([A-Z\d]{3})$/;

export function isValidRfc(value: string): boolean {
  return RFC_REGEX.test(value.trim().toUpperCase());
}

/** Placas: letras, números y guiones, 3 a 10 caracteres. */
export const PLATE_REGEX = /^[A-Z0-9-]{3,10}$/;

export function normalizePlate(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

/**
 * Número de contenedor ISO 6346: 3 letras de propietario + categoría (U, J, Z)
 * + 6 dígitos + dígito verificador.
 */
export function isValidContainerNumber(raw: string): boolean {
  const value = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(value)) return false;
  const letterValue = (c: string) => {
    // A=10, sin múltiplos de 11
    let v = 10;
    for (let code = 65; code < c.charCodeAt(0); code++) {
      v++;
      if (v % 11 === 0) v++;
    }
    return v;
  };
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = value[i]!;
    const v = /\d/.test(ch) ? Number(ch) : letterValue(ch);
    sum += v * 2 ** i;
  }
  const check = (sum % 11) % 10;
  return check === Number(value[10]);
}

/** Calcula el dígito verificador (útil para el seed). */
export function containerCheckDigit(first10: string): number {
  for (let d = 0; d <= 9; d++) if (isValidContainerNumber(first10 + d)) return d;
  return 0;
}

/** Número de empleado: alfanumérico de 3 a 20. */
export const EMPLOYEE_NUMBER_REGEX = /^[A-Z0-9-]{3,20}$/;

/** Teléfono MX de 10 dígitos (permite espacios, guiones y +52). */
// Repetición acotada ({10}) y cada vuelta exige un dígito: sin retroceso exponencial (revisado SEC-019)
// eslint-disable-next-line security/detect-unsafe-regex
export const PHONE_REGEX = /^(\+?52\s?)?(\d[\s-]?){10}$/;

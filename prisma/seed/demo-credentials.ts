/**
 * Credenciales de la DEMO (datos ficticios). Nunca se usan fuera del seed de demostración:
 * el seed se niega a correr en producción y `db:bootstrap` no los conoce.
 *
 * Secreto TOTP común a los usuarios demo cuyo rol exige segundo factor (SEC-007). Para
 * obtener el código vigente: `npm run demo:codigo`, o agrega este secreto a tu app de
 * autenticación (cuenta "SCA demo").
 */
export const DEMO_PASSWORD = "Demo2026!";
export const DEMO_TOTP_SECRET = "KNBUCRDFNVXTEMBSGZKE6VCQ";
/** PIN de caseta de los oficiales demo (D-S01): solo funciona en una tableta registrada. */
export const DEMO_GUARD_PIN = "582047";

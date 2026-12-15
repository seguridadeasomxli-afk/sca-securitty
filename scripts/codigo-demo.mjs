// Muestra el código 2FA vigente de los usuarios DEMO (secreto ficticio del seed).
// Uso: npm run demo:codigo
import { Secret, TOTP } from "otpauth";

if (process.env.NODE_ENV === "production") {
  console.error("Solo para la demo.");
  process.exit(1);
}
const DEMO_TOTP_SECRET = "KNBUCRDFNVXTEMBSGZKE6VCQ"; // = prisma/seed/demo-credentials.ts
const totp = new TOTP({ issuer: "SCA Control de Accesos", secret: Secret.fromBase32(DEMO_TOTP_SECRET) });
const left = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`Código 2FA demo: ${totp.generate()}  (vence en ${left} s; cada código sirve una sola vez)`);

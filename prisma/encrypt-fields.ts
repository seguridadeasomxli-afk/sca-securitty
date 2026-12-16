/**
 * Cifra en sitio los campos sensibles que sigan en texto plano (SEC-013). Idempotente.
 * Uso: `npm run db:encrypt-fields` (corre con el rol dueño, después de `db:deploy`).
 */
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
import { PrismaClient } from "@prisma/client";
import { pgAdapter } from "../src/lib/prisma-adapter";
import { encryptExistingFields, plaintextFieldCount } from "../src/lib/security/field-migration";

async function main() {
  const db = new PrismaClient({ adapter: pgAdapter() });
  try {
    console.log("Cifrando campos sensibles (identificación, licencia federal, teléfonos)…");
    const counts = await encryptExistingFields(db, console.log);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const left = await plaintextFieldCount(db);
    console.log(total ? `Listo: ${total} valores cifrados.` : "Nada que cifrar: todo estaba cifrado.");
    if (left) {
      console.error(`Quedan ${left} valores sin cifrar.`);
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}

void main();
